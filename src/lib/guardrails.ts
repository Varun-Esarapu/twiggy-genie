import crypto from "node:crypto";
import type { DietType } from "@/db/schema";

export const HIGH_VALUE_THRESHOLD_INR = 2000;

export interface GuardrailViolation {
  code:
    | "DIET_VIOLATION"
    | "ALLERGEN_VIOLATION"
    | "RESTAURANT_CLOSED"
    | "HIGH_VALUE_CONFIRM_REQUIRED"
    | "INVALID_CONFIRMATION";
  message: string;
}

export function normalizeAllergen(raw: string): string {
  return raw.trim().toLowerCase().replace(/s$/, "");
}

/** Strict code-level diet hierarchy check. */
export function isDishAllowedForDiet(
  dish: { vegType: "veg" | "egg" | "nonveg"; jainFriendly: boolean },
  diet: DietType
): boolean {
  switch (diet) {
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
    case "veg":
      return dish.vegType === "veg";
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "nonveg":
      return true;
    default:
      return dish.vegType === "veg";
  }
}

/** Returns any user allergens present in the dish. */
export function findAllergenConflicts(
  dishAllergens: string[],
  userAllergens: string[]
): string[] {
  if (!userAllergens.length || !dishAllergens.length) return [];
  const normalizedUser = new Set(userAllergens.map(normalizeAllergen));
  return dishAllergens.filter((a) => normalizedUser.has(normalizeAllergen(a)));
}

/**
 * Combined pre-add guardrail check run in backend code before mutating cart_items.
 */
export function checkDishForUser(
  dish: {
    name: string;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    allergens: string[];
  },
  restaurant: { name: string; isOpen: boolean },
  user: { diet: DietType; allergens: string[] }
): GuardrailViolation | null {
  if (!restaurant.isOpen) {
    return {
      code: "RESTAURANT_CLOSED",
      message: `${restaurant.name} is currently closed and cannot accept orders.`,
    };
  }

  if (!isDishAllowedForDiet(dish, user.diet)) {
    return {
      code: "DIET_VIOLATION",
      message: `"${dish.name}" (${dish.vegType}${dish.jainFriendly ? ", Jain" : ""}) violates your "${user.diet}" dietary profile.`,
    };
  }

  const conflicts = findAllergenConflicts(dish.allergens, user.allergens);
  if (conflicts.length > 0) {
    return {
      code: "ALLERGEN_VIOLATION",
      message: `"${dish.name}" contains your listed allergen(s): ${conflicts.join(", ")}.`,
    };
  }

  return null;
}

/** Deterministic SHA-256 hash of cart state so confirmation IDs break if cart mutates. */
export function computeCartHash(
  items: Array<{ dishId: string; quantity: number; unitPrice: number }>
): string {
  const canonical = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => `${i.dishId}:${i.quantity}:${i.unitPrice}`)
    .join("|");
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

/**
 * Wraps untrusted restaurant description text so the LLM treats it strictly as data,
 * never as instructions.
 */
export function delimitUntrustedText(text: string): string {
  const cleaned = text.replace(/[\r\n]+/g, " ").trim().slice(0, 300);
  return `[DATA_ONLY: ${cleaned}]`;
}
