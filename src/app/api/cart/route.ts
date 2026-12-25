import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth";
import {
  addToCart,
  clearCart,
  updateCartItemQuantity,
  viewCart,
} from "@/lib/commerce";

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const cart = await viewCart(user);
  return NextResponse.json(cart);
}

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const dishId = String(body.dish_id ?? body.dishId ?? "").trim();
  const quantity = Number(body.quantity ?? 1);
  if (!dishId) {
    return NextResponse.json({ error: "dish_id is required" }, { status: 400 });
  }
  const result = await addToCart(user, dishId, quantity);
  if (!result.ok) {
    return NextResponse.json(result, { status: 400 });
  }
  return NextResponse.json(result);
}

export async function PATCH(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const dishId = String(body.dish_id ?? body.dishId ?? "").trim();
  const delta = Number(body.delta ?? body.quantity ?? 0);
  if (!dishId) {
    return NextResponse.json({ error: "dish_id is required" }, { status: 400 });
  }
  const result = await updateCartItemQuantity(user, dishId, delta);
  if (!result.ok) {
    return NextResponse.json(result, { status: 400 });
  }
  return NextResponse.json(result);
}

export async function DELETE(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await clearCart(user);
  return NextResponse.json(result);
}
