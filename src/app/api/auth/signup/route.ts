import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  createSession,
  hashPassword,
  sanitizeUser,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { getCityCoords } from "@/lib/domain";

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).default("Twiggy User"),
  city: z.string().min(1).default("Bengaluru"),
  address: z.string().min(1).optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  defaultBudget: z.number().int().positive().default(500),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = signupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid signup input", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing[0]) {
      return NextResponse.json({ error: "Email already registered" }, { status: 409 });
    }

    const coords = getCityCoords(parsed.data.city);
    const passwordHash = await hashPassword(parsed.data.password);
    const [user] = await db
      .insert(users)
      .values({
        id: `usr_${crypto.randomUUID()}`,
        email,
        name: parsed.data.name,
        passwordHash,
        city: parsed.data.city,
        address: parsed.data.address ?? `${parsed.data.city} Central`,
        lat: coords.lat,
        lng: coords.lng,
        diet: parsed.data.diet,
        allergens: parsed.data.allergens,
        defaultBudget: parsed.data.defaultBudget,
      })
      .returning();

    const token = await createSession(user.id);
    const res = NextResponse.json({ user: sanitizeUser(user), token }, { status: 201 });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });
    return res;
  } catch (err) {
    console.error("POST /api/auth/signup failed:", err);
    return NextResponse.json({ error: "Signup failed" }, { status: 500 });
  }
}
