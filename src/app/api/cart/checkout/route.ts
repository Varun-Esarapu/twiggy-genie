import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth";
import { placeOrder, previewOrder } from "@/lib/commerce";

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({}));
  const highValueConfirmed = Boolean(body.high_value_confirmed);

  const preview = await previewOrder(user, highValueConfirmed);
  if (!preview.ok) {
    return NextResponse.json(preview, { status: 400 });
  }

  const placed = await placeOrder(user, preview.confirmation_id!);
  if (!placed.ok) {
    return NextResponse.json(placed, { status: 400 });
  }

  return NextResponse.json(placed);
}
