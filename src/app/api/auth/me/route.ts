import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getUserFromRequest, sanitizeUser } from "@/lib/auth";
import { getCityCoords } from "@/lib/domain";

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ user: sanitizeUser(user) });
}

const updateProfileSchema = z.object({
  name: z.string().min(1).optional(),
  city: z.string().min(1).optional(),
  address: z.string().min(1).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().positive().optional(),
});

export async function PATCH(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const parsed = updateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid profile update", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const coords = parsed.data.city ? getCityCoords(parsed.data.city) : undefined;
  const [updated] = await db
    .update(users)
    .set({
      ...(parsed.data.name ? { name: parsed.data.name } : {}),
      ...(parsed.data.city ? { city: parsed.data.city } : {}),
      ...(parsed.data.address ? { address: parsed.data.address } : {}),
      ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
      ...(parsed.data.diet ? { diet: parsed.data.diet } : {}),
      ...(parsed.data.allergens ? { allergens: parsed.data.allergens } : {}),
      ...(parsed.data.defaultBudget !== undefined
        ? { defaultBudget: parsed.data.defaultBudget }
        : {}),
    })
    .where(eq(users.id, user.id))
    .returning();

  return NextResponse.json({ user: sanitizeUser(updated) });
}
