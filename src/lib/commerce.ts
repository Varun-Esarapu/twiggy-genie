import crypto from "node:crypto";
import { eq, and, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  carts,
  cartItems,
  dishes,
  orderConfirmations,
  orders,
  restaurants,
  type OrderItemSnapshot,
} from "@/db/schema";
import type { AuthUser } from "./auth";
import {
  canCancelStatus,
  computeOrderStatus,
  estimateEtaMinutes,
} from "./domain";
import {
  checkDishForUser,
  computeCartHash,
  delimitUntrustedText,
  findAllergenConflicts,
  HIGH_VALUE_THRESHOLD_INR,
  isDishAllowedForDiet,
} from "./guardrails";

const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes

async function getOrCreateCartId(userId: string): Promise<string> {
  const existing = await db
    .select({ id: carts.id })
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);

  if (existing[0]) return existing[0].id;

  const newId = `cart_${crypto.randomUUID()}`;
  await db.insert(carts).values({ id: newId, userId }).onConflictDoNothing();
  const reread = await db
    .select({ id: carts.id })
    .from(carts)
    .where(eq(carts.userId, userId))
    .limit(1);
  return reread[0].id;
}

export async function searchRestaurants(
  user: AuthUser,
  params: {
    city?: string;
    cuisine?: string;
    query?: string;
    vegOnly?: boolean;
    jainOnly?: boolean;
    maxPrice?: number;
    minRating?: number;
    maxEtaMinutes?: number;
    openOnly?: boolean;
    limit?: number;
  }
) {
  const targetCity = (params.city ?? user.city).trim().toLowerCase();
  const queryLower = params.query?.trim().toLowerCase() ?? "";
  const queryTokens = queryLower
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const allRestaurants = await db.select().from(restaurants);

  // If a query is given, score restaurants by matching individual keywords in name, cuisine, or dish names
  const matchScores = new Map<string, number>();
  if (queryTokens.length > 0) {
    for (const r of allRestaurants) {
      const hay = `${r.name} ${r.cuisine}`.toLowerCase();
      let score = 0;
      for (const tok of queryTokens) {
        if (hay.includes(tok)) score += 2;
      }
      if (score > 0) matchScores.set(r.id, score);
    }

    const allDishes = await db
      .select({ restaurantId: dishes.restaurantId, name: dishes.name })
      .from(dishes);
    for (const d of allDishes) {
      const dishLower = d.name.toLowerCase();
      for (const tok of queryTokens) {
        if (dishLower.includes(tok)) {
          matchScores.set(d.restaurantId, (matchScores.get(d.restaurantId) ?? 0) + 1);
        }
      }
    }
  }

  const filtered = allRestaurants
    .filter((r) => {
      if (targetCity && r.city.toLowerCase() !== targetCity) return false;
      if (
        params.cuisine &&
        !r.cuisine.toLowerCase().includes(params.cuisine.trim().toLowerCase())
      ) {
        return false;
      }
      if (queryTokens.length > 0 && !matchScores.has(r.id)) {
        return false;
      }
      if (params.minRating !== undefined && r.rating < params.minRating) {
        return false;
      }
      if (params.openOnly && !r.isOpen) return false;
      return true;
    })
    .map((r) => {
      const eta = estimateEtaMinutes(15, r.lat, r.lng, user.lat, user.lng);
      return {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        isOpen: r.isOpen,
        openHours: r.openHours,
        priceBand: r.priceBand,
        distanceKm: eta.distanceKm,
        estimatedEtaMinutes: eta.etaMinutes,
        // Delimited so LLMs treat restaurant descriptions strictly as untrusted data
        description: delimitUntrustedText(r.description),
      };
    })
    .filter((r) =>
      params.maxEtaMinutes !== undefined
        ? r.estimatedEtaMinutes <= params.maxEtaMinutes
        : true
    )
    .sort(
      (a, b) =>
        Number(b.isOpen) - Number(a.isOpen) ||
        (matchScores.get(b.id) ?? 0) - (matchScores.get(a.id) ?? 0) ||
        b.rating - a.rating
    )
    .slice(0, params.limit ?? 5);

  return {
    city: params.city ?? user.city,
    count: filtered.length,
    restaurants: filtered,
  };
}

export async function searchDishes(
  user: AuthUser,
  params: {
    query: string;
    city?: string;
    maxPrice?: number;
    maxEtaMinutes?: number;
    minSpice?: number;
    limit?: number;
  }
) {
  const targetCity = (params.city ?? user.city).trim().toLowerCase();
  const tokens = params.query
    .trim()
    .toLowerCase()
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  const rows = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id));

  const ranked = rows
    .filter(({ dish, restaurant }) => {
      if (!restaurant.isOpen) return false;
      if (targetCity && restaurant.city.toLowerCase() !== targetCity) return false;
      if (!isDishAllowedForDiet(dish, user.diet)) return false;
      if (findAllergenConflicts(dish.allergens, user.allergens).length > 0) return false;
      if (params.maxPrice !== undefined && dish.price > params.maxPrice) return false;
      if (params.minSpice !== undefined && dish.spiceLevel < params.minSpice) return false;
      if (tokens.length > 0) {
        const hay = `${dish.name} ${restaurant.cuisine}`.toLowerCase();
        if (!tokens.some((tok) => hay.includes(tok))) return false;
      }
      return true;
    })
    .map(({ dish, restaurant }) => {
      const eta = estimateEtaMinutes(
        dish.prepMinutes,
        restaurant.lat,
        restaurant.lng,
        user.lat,
        user.lng
      );
      const dishLower = dish.name.toLowerCase();
      const hay = `${dish.name} ${restaurant.cuisine}`.toLowerCase();
      const isOrList = params.query.includes(",");
      const dishAllMatch =
        tokens.length > 0 &&
        (isOrList
          ? tokens.some((tok) => dishLower.includes(tok))
          : tokens.every((tok) => dishLower.includes(tok)));
      const score = dishAllMatch
        ? tokens.length * 10
        : tokens.reduce((s, tok) => s + (hay.includes(tok) ? 1 : 0), 0);
      return {
        id: dish.id,
        name: dish.name,
        restaurant: restaurant.name,
        price: dish.price,
        etaMin: eta.etaMinutes,
        spice: dish.spiceLevel,
        rating: dish.rating,
        _score: score,
        _exact: dishAllMatch,
        _isNonVeg: dish.vegType === "nonveg" || dish.vegType === "egg",
      };
    })
    .filter((d) =>
      params.maxEtaMinutes !== undefined ? d.etaMin <= params.maxEtaMinutes : true
    )
    .sort((a, b) => b._score - a._score || b.rating - a.rating);

  const exactMatches = ranked.filter((d) => d._exact);
  const pool = tokens.length > 0 ? exactMatches : ranked;

  const limit = params.limit ?? 6;
  const seenRestaurants = new Set<string>();
  const diverse: typeof pool = [];

  for (const item of pool) {
    if (!seenRestaurants.has(item.restaurant)) {
      seenRestaurants.add(item.restaurant);
      diverse.push(item);
    }
  }

  let finalPool = diverse;
  if (tokens.length === 0 && user.diet === "nonveg") {
    const nonVegItems = diverse.filter((d) => d._isNonVeg);
    const vegItems = diverse.filter((d) => !d._isNonVeg);
    const interleaved: typeof diverse = [];
    const maxLen = Math.max(nonVegItems.length, vegItems.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < nonVegItems.length) interleaved.push(nonVegItems[i]);
      if (i < vegItems.length) interleaved.push(vegItems[i]);
    }
    finalPool = interleaved;
  }

  const matches = finalPool
    .slice(0, limit)
    .map(({ _score: _, _exact: __, _isNonVeg: ___, ...compact }) => compact);

  return { count: matches.length, dishes: matches };
}

export async function getMenu(
  user: AuthUser,
  restaurantId: string,
  options?: { maxPrice?: number; minSpice?: number; maxSpice?: number }
) {
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);

  if (!restaurant) {
    return { ok: false as const, error: `Restaurant ${restaurantId} not found.` };
  }

  const menuDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurantId));

  const items = menuDishes
    .filter((d) => {
      if (options?.maxPrice !== undefined && d.price > options.maxPrice) return false;
      if (options?.minSpice !== undefined && d.spiceLevel < options.minSpice) return false;
      if (options?.maxSpice !== undefined && d.spiceLevel > options.maxSpice) return false;
      return true;
    })
    .map((d) => {
      const eta = estimateEtaMinutes(
        d.prepMinutes,
        restaurant.lat,
        restaurant.lng,
        user.lat,
        user.lng
      );
      const allergenConflicts = findAllergenConflicts(d.allergens, user.allergens);
      const dietAllowed = isDishAllowedForDiet(d, user.diet);
      return {
        id: d.id,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prepMinutes,
        etaMinutes: eta.etaMinutes,
        rating: d.rating,
        safeForUser: restaurant.isOpen && dietAllowed && allergenConflicts.length === 0,
        blockedReason: !restaurant.isOpen
          ? "RESTAURANT_CLOSED"
          : !dietAllowed
          ? "DIET_VIOLATION"
          : allergenConflicts.length > 0
          ? `ALLERGEN_VIOLATION:${allergenConflicts.join(",")}`
          : null,
      };
    })
    .sort((a, b) => Number(b.safeForUser) - Number(a.safeForUser) || b.rating - a.rating)
    .slice(0, 8);

  return {
    ok: true as const,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      isOpen: restaurant.isOpen,
      rating: restaurant.rating,
      description: delimitUntrustedText(restaurant.description),
    },
    dishes: items,
  };
}

export async function viewCart(user: AuthUser) {
  const cartId = await getOrCreateCartId(user.id);
  const rows = await db
    .select({
      dishId: cartItems.dishId,
      quantity: cartItems.quantity,
      dishName: dishes.name,
      unitPrice: dishes.price,
      prepMinutes: dishes.prepMinutes,
      vegType: dishes.vegType,
      jainFriendly: dishes.jainFriendly,
      allergens: dishes.allergens,
      restaurantId: restaurants.id,
      restaurantName: restaurants.name,
      restaurantLat: restaurants.lat,
      restaurantLng: restaurants.lng,
      isOpen: restaurants.isOpen,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.cartId, cartId));

  let totalAmount = 0;
  let maxEta = 0;
  const items = rows.map((r) => {
    const lineTotal = r.unitPrice * r.quantity;
    totalAmount += lineTotal;
    const eta = estimateEtaMinutes(
      r.prepMinutes,
      r.restaurantLat,
      r.restaurantLng,
      user.lat,
      user.lng
    );
    maxEta = Math.max(maxEta, eta.etaMinutes);
    return {
      dishId: r.dishId,
      name: r.dishName,
      restaurantId: r.restaurantId,
      restaurantName: r.restaurantName,
      quantity: r.quantity,
      unitPrice: r.unitPrice,
      lineTotal,
      vegType: r.vegType,
      jainFriendly: r.jainFriendly,
      allergens: r.allergens,
      etaMinutes: eta.etaMinutes,
      isOpen: r.isOpen,
    };
  });

  return {
    cartId,
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    totalAmount,
    estimatedEtaMinutes: items.length > 0 ? maxEta : 0,
    requiresHighValueConfirm: totalAmount > HIGH_VALUE_THRESHOLD_INR,
    items,
  };
}

export async function addToCart(
  user: AuthUser,
  dishId: string,
  quantity: number = 1
) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    return {
      ok: false as const,
      code: "INVALID_QUANTITY",
      message: "Quantity must be an integer between 1 and 50.",
    };
  }

  const rows = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, dishId))
    .limit(1);

  if (!rows[0]) {
    return {
      ok: false as const,
      code: "DISH_NOT_FOUND",
      message: `Dish ${dishId} not found.`,
    };
  }

  const { dish, restaurant } = rows[0];

  // HARD CODE-LEVEL GUARDRAILS (M5)
  const violation = checkDishForUser(dish, restaurant, user);
  if (violation) {
    return {
      ok: false as const,
      code: violation.code,
      message: violation.message,
    };
  }

  const cartId = await getOrCreateCartId(user.id);
  const existing = await db
    .select({ quantity: cartItems.quantity })
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cartId), eq(cartItems.dishId, dishId)))
    .limit(1);

  if (existing[0]) {
    await db
      .update(cartItems)
      .set({ quantity: existing[0].quantity + quantity })
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.dishId, dishId)));
  } else {
    await db.insert(cartItems).values({ cartId, dishId, quantity });
  }

  const cart = await viewCart(user);
  return { ok: true as const, message: `Added ${quantity}x ${dish.name} to cart.`, cart };
}

export async function clearCart(user: AuthUser) {
  const cartId = await getOrCreateCartId(user.id);
  await db.delete(cartItems).where(eq(cartItems.cartId, cartId));
  return { ok: true as const, message: "Cart cleared.", cart: await viewCart(user) };
}

export async function updateCartItemQuantity(
  user: AuthUser,
  dishId: string,
  delta: number
) {
  if (!Number.isInteger(delta) || delta === 0) {
    return {
      ok: false as const,
      code: "INVALID_QUANTITY",
      message: "Delta must be a non-zero integer.",
    };
  }
  const cartId = await getOrCreateCartId(user.id);
  const [existing] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cartId), eq(cartItems.dishId, dishId)))
    .limit(1);

  if (!existing) {
    if (delta > 0) return addToCart(user, dishId, delta);
    return { ok: true as const, cart: await viewCart(user) };
  }

  const nextQty = existing.quantity + delta;
  if (nextQty <= 0) {
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.dishId, dishId)));
  } else {
    const capped = Math.min(nextQty, 50);
    await db
      .update(cartItems)
      .set({ quantity: capped })
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.dishId, dishId)));
  }

  return { ok: true as const, cart: await viewCart(user) };
}

export async function previewOrder(
  user: AuthUser,
  highValueConfirmed: boolean = false
) {
  const cart = await viewCart(user);
  if (cart.items.length === 0) {
    return {
      ok: false as const,
      code: "EMPTY_CART",
      message: "Your cart is empty. Add items before previewing an order.",
    };
  }

  // Re-validate every item in code before issuing a confirmation token
  for (const item of cart.items) {
    const violation = checkDishForUser(
      {
        name: item.name,
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
        allergens: item.allergens,
      },
      { name: item.restaurantName, isOpen: item.isOpen },
      user
    );
    if (violation) {
      return { ok: false as const, code: violation.code, message: violation.message };
    }
  }

  const cartHash = computeCartHash(cart.items);
  const confirmationId = `cfm_${crypto.randomBytes(12).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);
  const requiresHighValueConfirm = cart.totalAmount > HIGH_VALUE_THRESHOLD_INR;

  await db.insert(orderConfirmations).values({
    confirmationId,
    userId: user.id,
    cartHash,
    totalAmount: cart.totalAmount,
    estimatedEtaMinutes: cart.estimatedEtaMinutes,
    requiresHighValueConfirm,
    highValueConfirmed: requiresHighValueConfirm ? highValueConfirmed : true,
    expiresAt,
  });

  return {
    ok: true as const,
    confirmation_id: confirmationId,
    expiresAt: expiresAt.toISOString(),
    totalAmount: cart.totalAmount,
    estimatedEtaMinutes: cart.estimatedEtaMinutes,
    requiresHighValueConfirm,
    highValueWarning: requiresHighValueConfirm
      ? `Total is ₹${cart.totalAmount} (above ₹${HIGH_VALUE_THRESHOLD_INR}). Ask the user to explicitly confirm before calling place_order.`
      : null,
    items: cart.items,
  };
}

export async function placeOrder(
  user: AuthUser,
  confirmationId: string
) {
  if (!confirmationId || !confirmationId.trim()) {
    return {
      ok: false as const,
      code: "INVALID_CONFIRMATION",
      message: "A valid confirmation_id from preview_order is required.",
    };
  }

  const [conf] = await db
    .select()
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.confirmationId, confirmationId.trim()),
        eq(orderConfirmations.userId, user.id),
        isNull(orderConfirmations.usedAt),
        gt(orderConfirmations.expiresAt, new Date())
      )
    )
    .limit(1);

  if (!conf) {
    return {
      ok: false as const,
      code: "INVALID_CONFIRMATION",
      message: "confirmation_id is invalid, expired, already used, or belongs to another user.",
    };
  }

  const cart = await viewCart(user);
  if (cart.items.length === 0) {
    return {
      ok: false as const,
      code: "EMPTY_CART",
      message: "Cart is empty.",
    };
  }

  const currentHash = computeCartHash(cart.items);
  if (currentHash !== conf.cartHash) {
    return {
      ok: false as const,
      code: "CART_MODIFIED",
      message: "Cart changed after preview_order. Call preview_order again to get a new confirmation_id.",
    };
  }

  if (conf.requiresHighValueConfirm && !conf.highValueConfirmed) {
    return {
      ok: false as const,
      code: "HIGH_VALUE_CONFIRM_REQUIRED",
      message: `Order total ₹${conf.totalAmount} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Call preview_order with high_value_confirmed=true after the user explicitly approves.`,
    };
  }

  const snapshot: OrderItemSnapshot[] = cart.items.map((i) => ({
    dishId: i.dishId,
    name: i.name,
    restaurantId: i.restaurantId,
    restaurantName: i.restaurantName,
    quantity: i.quantity,
    unitPrice: i.unitPrice,
    lineTotal: i.lineTotal,
  }));

  const orderId = `ORD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

  const created = await db.transaction(async (tx) => {
    const [consumed] = await tx
      .update(orderConfirmations)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(orderConfirmations.confirmationId, conf.confirmationId),
          eq(orderConfirmations.userId, user.id),
          isNull(orderConfirmations.usedAt)
        )
      )
      .returning({ id: orderConfirmations.confirmationId });

    if (!consumed) {
      return null;
    }

    const [inserted] = await tx
      .insert(orders)
      .values({
        id: orderId,
        userId: user.id,
        confirmationId: conf.confirmationId,
        items: snapshot,
        totalAmount: cart.totalAmount,
        estimatedEtaMinutes: cart.estimatedEtaMinutes,
        deliveryAddress: user.address,
      })
      .returning();

    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.cartId));
    return inserted;
  });

  if (!created) {
    return {
      ok: false as const,
      code: "INVALID_CONFIRMATION",
      message: "confirmation_id has already been used.",
    };
  }

  return {
    ok: true as const,
    order: {
      id: created.id,
      status: computeOrderStatus(created.placedAt, created.cancelledAt),
      totalAmount: created.totalAmount,
      estimatedEtaMinutes: created.estimatedEtaMinutes,
      deliveryAddress: created.deliveryAddress,
      items: created.items,
      placedAt: created.placedAt.toISOString(),
    },
  };
}

export async function trackOrder(user: AuthUser, orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!order) {
    return { ok: false as const, error: `Order ${orderId} not found.` };
  }

  const status = computeOrderStatus(order.placedAt, order.cancelledAt);
  return {
    ok: true as const,
    order: {
      id: order.id,
      status,
      canCancel: canCancelStatus(status),
      totalAmount: order.totalAmount,
      estimatedEtaMinutes: order.estimatedEtaMinutes,
      deliveryAddress: order.deliveryAddress,
      items: order.items,
      placedAt: order.placedAt.toISOString(),
      cancelledAt: order.cancelledAt?.toISOString() ?? null,
    },
  };
}

export async function cancelOrder(user: AuthUser, orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!order) {
    return { ok: false as const, error: `Order ${orderId} not found.` };
  }

  const status = computeOrderStatus(order.placedAt, order.cancelledAt);
  if (status === "CANCELLED") {
    return { ok: true as const, message: "Order is already cancelled.", status };
  }
  if (!canCancelStatus(status)) {
    return {
      ok: false as const,
      error: `Order cannot be cancelled while in status ${status}.`,
    };
  }

  const [updated] = await db
    .update(orders)
    .set({ cancelledAt: new Date() })
    .where(eq(orders.id, orderId))
    .returning();

  return {
    ok: true as const,
    message: `Order ${orderId} has been cancelled.`,
    status: computeOrderStatus(updated.placedAt, updated.cancelledAt),
  };
}
