import { NextResponse } from "next/server";
import { z } from "zod";
import { createEvalUserAndToken } from "@/lib/auth";

const evalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  budget: z.number().int().positive().default(500),
});

/**
 * Required automated-test contract:
 * POST /api/eval/token
 * Creates a fresh isolated user with the given profile and returns { token }.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = evalTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid profile payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { token } = await createEvalUserAndToken(parsed.data);
    return NextResponse.json({ token }, { status: 201 });
  } catch (err) {
    console.error("POST /api/eval/token failed:", err);
    return NextResponse.json({ error: "Failed to create eval token" }, { status: 500 });
  }
}
