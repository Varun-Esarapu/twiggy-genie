import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { getUserFromRequest } from "@/lib/auth";
import { canCancelStatus, computeOrderStatus } from "@/lib/domain";

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.placedAt))
    .limit(10);

  const enriched = rows.map((o) => {
    const status = computeOrderStatus(o.placedAt, o.cancelledAt);
    return {
      id: o.id,
      status,
      canCancel: canCancelStatus(status),
      totalAmount: o.totalAmount,
      estimatedEtaMinutes: o.estimatedEtaMinutes,
      deliveryAddress: o.deliveryAddress,
      items: o.items,
      placedAt: o.placedAt.toISOString(),
      cancelledAt: o.cancelledAt?.toISOString() ?? null,
    };
  });

  return NextResponse.json({ orders: enriched });
}
