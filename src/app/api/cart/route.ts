import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth";
import { viewCart } from "@/lib/commerce";

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const cart = await viewCart(user);
  return NextResponse.json(cart);
}
