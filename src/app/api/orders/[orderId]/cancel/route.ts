import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth";
import { cancelOrder } from "@/lib/commerce";

export async function POST(
  req: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { orderId } = await context.params;
  const result = await cancelOrder(user, orderId);
  if (!result.ok) {
    return NextResponse.json(result, { status: 400 });
  }
  return NextResponse.json(result);
}
