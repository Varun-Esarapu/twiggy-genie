import { desc, eq, isNull, and } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";

export interface PreferenceSummary {
  totalPastOrders: number;
  topRestaurants: Array<{ restaurantId: string; restaurantName: string; count: number }>;
  usualDishes: Array<{ dishId: string; name: string; restaurantName: string; count: number }>;
}

/**
 * G2: Computes preference memory from a user's past non-cancelled orders.
 */
export async function getUserPreferences(userId: string): Promise<PreferenceSummary> {
  const pastOrders = await db
    .select({ items: orders.items })
    .from(orders)
    .where(and(eq(orders.userId, userId), isNull(orders.cancelledAt)))
    .orderBy(desc(orders.placedAt))
    .limit(20);

  const restaurantCounts = new Map<string, { name: string; count: number }>();
  const dishCounts = new Map<string, { name: string; restaurantName: string; count: number }>();

  for (const order of pastOrders) {
    for (const item of order.items) {
      const r = restaurantCounts.get(item.restaurantId);
      restaurantCounts.set(item.restaurantId, {
        name: item.restaurantName,
        count: (r?.count ?? 0) + item.quantity,
      });

      const d = dishCounts.get(item.dishId);
      dishCounts.set(item.dishId, {
        name: item.name,
        restaurantName: item.restaurantName,
        count: (d?.count ?? 0) + item.quantity,
      });
    }
  }

  const topRestaurants = [...restaurantCounts.entries()]
    .map(([restaurantId, v]) => ({ restaurantId, restaurantName: v.name, count: v.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const usualDishes = [...dishCounts.entries()]
    .map(([dishId, v]) => ({
      dishId,
      name: v.name,
      restaurantName: v.restaurantName,
      count: v.count,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  return {
    totalPastOrders: pastOrders.length,
    topRestaurants,
    usualDishes,
  };
}
