import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { eq, and, gt } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users, type DietType } from "@/db/schema";
import { getCityCoords } from "./domain";

export const SESSION_COOKIE_NAME = "twiggy_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type AuthUser = typeof users.$inferSelect;

export function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function createSession(userId: string): Promise<string> {
  const rawToken = `tg_${crypto.randomBytes(24).toString("base64url")}`;
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessions).values({
    tokenHash,
    userId,
    expiresAt,
  });

  return rawToken;
}

export async function getUserByToken(
  rawToken: string | null | undefined
): Promise<AuthUser | null> {
  if (!rawToken) return null;
  const cleaned = rawToken.trim();
  if (!cleaned) return null;

  const tokenHash = hashToken(cleaned);
  const rows = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
    .limit(1);

  return rows[0]?.user ?? null;
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (!auth) return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export async function getUserFromRequest(req: Request): Promise<AuthUser | null> {
  const bearer = extractBearerToken(req);
  if (bearer) {
    return getUserByToken(bearer);
  }

  const cookieHeader = req.headers.get("cookie") ?? "";
  const match = cookieHeader.match(
    new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`)
  );
  if (match) {
    return getUserByToken(decodeURIComponent(match[1]));
  }

  return null;
}

export function sanitizeUser(user: AuthUser) {
  const { passwordHash: _pw, ...safe } = user;
  return safe;
}

export async function createEvalUserAndToken(input: {
  diet: DietType;
  allergens: string[];
  city: string;
  budget: number;
}): Promise<{ user: AuthUser; token: string }> {
  const id = `eval_${crypto.randomUUID()}`;
  const coords = getCityCoords(input.city);

  const [user] = await db
    .insert(users)
    .values({
      id,
      name: `Eval User (${input.diet})`,
      city: input.city,
      address: `${input.city} Central`,
      lat: coords.lat,
      lng: coords.lng,
      diet: input.diet,
      allergens: input.allergens,
      defaultBudget: input.budget,
      isEvalUser: true,
    })
    .returning();

  const token = await createSession(user.id);
  return { user, token };
}
