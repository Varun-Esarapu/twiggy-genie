import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema";
import { getUserFromRequest } from "@/lib/auth";
import { computeOrderStatus } from "@/lib/domain";

export const maxDuration = 60;

/**
 * G3: Server-Sent Events (SSE) stream pushing live order status updates.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ orderId: string }> }
) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { orderId } = await context.params;
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
    .limit(1);

  if (!order) {
    return new Response("Order not found", { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let lastStatus = "";
      let ticks = 0;
      const maxTicks = 10; // ~50s max per SSE connection on serverless

      while (ticks < maxTicks) {
        if (req.signal.aborted) break;

        const [fresh] = await db
          .select({ placedAt: orders.placedAt, cancelledAt: orders.cancelledAt })
          .from(orders)
          .where(eq(orders.id, orderId))
          .limit(1);

        if (!fresh) break;

        const status = computeOrderStatus(fresh.placedAt, fresh.cancelledAt);
        if (status !== lastStatus) {
          lastStatus = status;
          const payload = JSON.stringify({
            orderId,
            status,
            updatedAt: new Date().toISOString(),
          });
          controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
        }

        if (status === "DELIVERED" || status === "CANCELLED") {
          break;
        }

        ticks++;
        await new Promise((r) => setTimeout(r, 5000));
      }

      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
