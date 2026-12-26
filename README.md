# Twiggy Genie — Order Food Over MCP

**Live Demo:** https://twiggy-genie-ai.vercel.app/  
**MCP Endpoint:** `https://twiggy-genie-ai.vercel.app/mcp` (Streamable HTTP, `Authorization: Bearer <token>`)

Twiggy Genie is a full-stack food-ordering platform exposing its catalog, cart, and order lifecycle through a **remote Streamable HTTP MCP server (`/mcp`)**, paired with a **Groq-powered streaming web agent** and **code-level safety guardrails**.

## Architecture

- **Commerce API & Shared Service** (`src/lib/commerce.ts`): restaurants, menus, carts, ETA calculator (`prep_minutes` + Haversine travel time), deterministic order-status simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` / `CANCELLED`), and closed-restaurant enforcement.
- **Remote MCP Server** (`src/app/mcp/route.ts`): Streamable HTTP JSON-RPC 2.0 endpoint at `/mcp`, authenticated per user with `Authorization: Bearer <token>`.
- **Genie Web Agent** (`src/app/api/chat/route.ts`, `src/app/page.tsx`): streaming chat using Vercel AI SDK + Groq (`openai/gpt-oss-120b`) with 3-step visual discovery pills (`Spicy` / `Mild & comforting` / `Sweet` → dish pills → restaurant/price cards with `+ Add`), zero markdown tables, collapsible MCP trace, slide-over Bag with `−`/`+` quantity stepper (`PATCH /api/cart`), direct `Cancel order` button (`POST /api/orders/[orderId]/cancel`), and voice STT/TTS (`/api/transcribe`, `/api/tts`).
- **Database**: PostgreSQL (Supabase) managed with Drizzle ORM (`src/db/schema.ts`), seeded with **120 restaurants** (`R001`–`R120`) and **3,000 dishes** (`D0001`–`D3000`).

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the diagram, data model, and design trade-offs.

## Required MCP Tools

All 8 exact tool names are exposed at `POST /mcp`:
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order` (returns short-lived `confirmation_id`)
6. `place_order` (requires valid, unexpired `confirmation_id` matching cart hash)
7. `track_order`
8. `cancel_order`

## Getting a Test Token

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Returns `{"token": "tg_..."}`. Use it as `Authorization: Bearer <token>` against `POST /mcp`.

```bash
# 2-step quick MCP verification against the live deployment
TOKEN=$(curl -s -X POST https://twiggy-genie-ai.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -e "const d = JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.token ?? '');")

curl -s -X POST https://twiggy-genie-ai.vercel.app/mcp \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

> Note: Over MCP, dish-level filtering flows through `search_restaurants` + `get_menu`.

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in `DATABASE_URL`, `GROQ_API_KEY`, and `APP_SECRET`.
3. Push schema & seed dataset:
   ```bash
   npm run db:push
   npm run db:seed
   ```
4. Start dev server:
   ```bash
   npm run dev
   ```
5. Run the M6 eval script (against running server):
   ```bash
   npm run eval
   ```

## Feature Status

- [x] M1 Auth & profile (`signup`, `login`, `me`, `POST /api/eval/token`, diet-rule preview)
- [x] M2 Commerce API (keyword search, Haversine ETA, lifecycle simulator, closed-restaurant blocking)
- [x] M3 Remote MCP server (`/mcp`, all 8 exact tools, typed schemas, `confirmation_id` lock)
- [x] M4 Genie streaming agent (Groq `openai/gpt-oss-120b`, context compaction, `search_dishes`, `clear_cart`, `pending_confirmation_id` injection, dynamic action pills)
- [x] M5 Code-level guardrails (diet hierarchy, allergens, closed restaurants, > ₹2,000 confirmation, `[DATA_ONLY: ...]` prompt-injection wrapping)
- [x] M6 Reproducible eval script (`scripts/eval.ts`, 25/25 intents, 0 violations)
- [x] G1 Streaming replies with collapsible MCP trace, 3-step clickable discovery pills & visual dish cards (no markdown tables)
- [x] G2 Preference memory from past orders
- [x] G3 Live order tracking pushed via SSE (`/api/orders/[orderId]/stream`) + 5-step progress bar
- [x] Bonus: IST time-of-day meal context & Hinglish support
- [x] Unit tests (`npm run test:unit` — 12/12 passing)

## M6 Eval Results

```text
Intents run:           25
Task success:          25/25 (100.0%)
Constraint violations: 0
Avg tool calls/intent: 5.40
Avg latency/intent:    1405 ms
Est. LLM cost/intent:  $0.00 (deterministic MCP guardrail eval)
```

## AI Usage Log

Built with Antigravity (AI pair-programming assistant) for scaffolding, Drizzle schema design, MCP JSON-RPC handler, guardrail tests, and documentation. Every file, schema, and guardrail was reviewed and verified live against Supabase and local endpoints.
