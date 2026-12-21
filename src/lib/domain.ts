export const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export function getCityCoords(city: string): { lat: number; lng: number } {
  const match = Object.entries(CITY_COORDS).find(
    ([name]) => name.toLowerCase() === city.trim().toLowerCase()
  );
  return match ? match[1] : CITY_COORDS.Bengaluru;
}

/** Haversine distance in kilometers between two lat/lng points. */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Delivery ETA = prep_minutes + travel time (3 min per km, capped reasonably).
 * Minimum travel buffer is 5 minutes.
 */
export function estimateEtaMinutes(
  prepMinutes: number,
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number
): { etaMinutes: number; distanceKm: number; travelMinutes: number } {
  const distanceKm = Number(
    haversineKm(restaurantLat, restaurantLng, userLat, userLng).toFixed(2)
  );
  const travelMinutes = Math.max(5, Math.min(45, Math.round(distanceKm * 3)));
  return {
    etaMinutes: prepMinutes + travelMinutes,
    distanceKm,
    travelMinutes,
  };
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

/**
 * Deterministic serverless-safe order status simulator.
 * Advances automatically based on elapsed seconds since placedAt:
 *   0–20s   -> PLACED
 *   20–50s  -> ACCEPTED
 *   50–100s -> PREPARING
 *   100–160s -> OUT_FOR_DELIVERY
 *   160s+   -> DELIVERED
 */
export function computeOrderStatus(
  placedAt: Date,
  cancelledAt: Date | null,
  now: Date = new Date()
): OrderStatus {
  if (cancelledAt) return "CANCELLED";
  const elapsedSeconds = Math.max(
    0,
    (now.getTime() - placedAt.getTime()) / 1000
  );
  if (elapsedSeconds < 20) return "PLACED";
  if (elapsedSeconds < 50) return "ACCEPTED";
  if (elapsedSeconds < 100) return "PREPARING";
  if (elapsedSeconds < 160) return "OUT_FOR_DELIVERY";
  return "DELIVERED";
}

export function canCancelStatus(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED" || status === "PREPARING";
}
