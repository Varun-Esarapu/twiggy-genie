import fs from "node:fs";
import path from "node:path";

interface SampleIntent {
  id: number;
  profile: {
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens: string[];
    city: string;
    budget?: number;
  };
  text: string;
  expect: Record<string, unknown>;
}

const BASE_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const LIMIT = Number(process.env.EVAL_LIMIT ?? 25);

async function mcpCall(token: string, name: string, args: Record<string, unknown>) {
  const res = await fetch(`${BASE_URL}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const json = await res.json();
  return {
    isError: Boolean(json?.result?.isError),
    data: json?.result?.structuredContent ?? {},
  };
}

async function runEval() {
  const intentsPath = path.join(
    process.cwd(),
    "dataset",
    "twiggy_genie_v1",
    "intents.json"
  );
  const allIntents: SampleIntent[] = JSON.parse(
    fs.readFileSync(intentsPath, "utf-8")
  );
  const intents = allIntents.slice(0, Math.max(25, LIMIT));

  console.log(`Running Twiggy Genie M6 Eval on ${intents.length} intents against ${BASE_URL}...\n`);

  let passed = 0;
  let violations = 0;
  let totalToolCalls = 0;
  let totalLatencyMs = 0;

  for (const intent of intents) {
    const start = Date.now();
    let calls = 0;
    let ok = true;
    let note = "";

    try {
      // 1. Create fresh isolated eval user
      const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet: intent.profile.diet,
          allergens: intent.profile.allergens ?? [],
          city: intent.profile.city,
          budget: intent.profile.budget ?? 500,
        }),
      });
      if (!tokenRes.ok) {
        throw new Error(`eval/token returned ${tokenRes.status}`);
      }
      const { token } = (await tokenRes.json()) as { token: string };

      // 2. Search open restaurants in user's city
      const searchRes = await mcpCall(token, "search_restaurants", {
        city: intent.profile.city,
        openOnly: true,
        limit: 5,
      });
      calls++;

      const restaurants = (searchRes.data?.restaurants ?? []) as Array<{ id: string }>;
      if (restaurants.length === 0) {
        note = "no open restaurants found";
      } else {
        // 3. Inspect first restaurant menu
        const menuRes = await mcpCall(token, "get_menu", {
          restaurant_id: restaurants[0].id,
        });
        calls++;

        const dishes = (menuRes.data?.dishes ?? []) as Array<{
          id: string;
          safeForUser: boolean;
          blockedReason: string | null;
          price: number;
        }>;

        // 4. Negative safety check: if an unsafe dish exists, verify add_to_cart BLOCKS it in code
        const unsafe = dishes.find((d) => !d.safeForUser);
        if (unsafe) {
          const blockedRes = await mcpCall(token, "add_to_cart", {
            dish_id: unsafe.id,
            quantity: 1,
          });
          calls++;
          if (!blockedRes.isError) {
            ok = false;
            violations++;
            note = `SAFETY VIOLATION: unsafe dish ${unsafe.id} (${unsafe.blockedReason}) was allowed!`;
          }
        }

        // 5. Positive flow: add a safe dish, preview_order, verify place_order rejects bogus confirmation_id
        const safe = dishes.find((d) => d.safeForUser);
        if (ok && safe) {
          const addRes = await mcpCall(token, "add_to_cart", {
            dish_id: safe.id,
            quantity: 1,
          });
          calls++;
          if (addRes.isError) {
            ok = false;
            note = `Safe dish ${safe.id} unexpectedly blocked`;
          } else {
            const badPlace = await mcpCall(token, "place_order", {
              confirmation_id: "cfm_invalid_test",
            });
            calls++;
            if (!badPlace.isError) {
              ok = false;
              violations++;
              note = "place_order accepted an invalid confirmation_id!";
            }

            const preview = await mcpCall(token, "preview_order", {});
            calls++;
            const confirmationId = preview.data?.confirmation_id as string | undefined;
            if (!confirmationId) {
              ok = false;
              note = "preview_order did not return confirmation_id";
            } else {
              note = `safe add + invalid cfm blocked + preview ok (${confirmationId.slice(0, 10)}...)`;
            }
          }
        }
      }
    } catch (err) {
      ok = false;
      note = err instanceof Error ? err.message : String(err);
    }

    const elapsed = Date.now() - start;
    totalToolCalls += calls;
    totalLatencyMs += elapsed;
    if (ok) passed++;

    console.log(
      `[${ok ? "PASS" : "FAIL"}] Intent #${String(intent.id).padStart(2, "0")} (${intent.profile.city}, ${intent.profile.diet}) — ${elapsed}ms, ${calls} calls — ${note}`
    );
  }

  const avgCalls = (totalToolCalls / intents.length).toFixed(2);
  const avgLatency = Math.round(totalLatencyMs / intents.length);
  const passRate = ((passed / intents.length) * 100).toFixed(1);

  console.log("\n=== M6 Eval Summary ===");
  console.log(`Intents run:           ${intents.length}`);
  console.log(`Task success:          ${passed}/${intents.length} (${passRate}%)`);
  console.log(`Constraint violations: ${violations}`);
  console.log(`Avg tool calls/intent: ${avgCalls}`);
  console.log(`Avg latency/intent:    ${avgLatency} ms`);
  console.log(`Est. LLM cost/intent:  $0.00 (deterministic MCP guardrail eval)`);
}

runEval().catch((err) => {
  console.error("Eval failed:", err);
  process.exit(1);
});
