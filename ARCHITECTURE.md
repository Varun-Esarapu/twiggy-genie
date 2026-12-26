# Architecture — Twiggy Genie

## System Diagram

```mermaid
flowchart LR
  User["User (Web UI / Claude / Cursor / Eval)"] --> Web["Next.js Genie UI (Streaming Chat + Live Cart)"]
  User --> MCP["POST /mcp (Streamable HTTP JSON-RPC)"]
  User --> Eval["POST /api/eval/token"]
  Web --> Chat["POST /api/chat (Groq openai/gpt-oss-120b)"]
  Chat --> Tools["src/lib/mcp-tools.ts (Zod + Shared Executors)"]
  MCP --> Tools
  Tools --> Commerce["src/lib/commerce.ts"]
  Commerce --> Guard["src/lib/guardrails.ts (Diet, Allergen, Closed, >₹2000, Hash)"]
  Commerce --> DB["Supabase PostgreSQL (Drizzle ORM)"]
  Eval --> Auth["src/lib/auth.ts (SHA-256 Bearer Tokens)"]
  Auth --> DB
```

## Data Model

- `users`: profile (`city`, `address`, `lat`, `lng`, `diet`, `allergens[]`, `default_budget`).
- `sessions`: SHA-256 hashed bearer tokens with expiration.
- `restaurants`: dataset IDs `R001`–`R120`.
- `dishes`: dataset IDs `D0001`–`D3000`.
- `carts` & `cart_items`: strictly isolated per `user_id`.
- `order_confirmations`: stores `confirmation_id`, `cart_hash`, `total_amount`, `requires_high_value_confirm`, `high_value_confirmed`, `expires_at`, and `used_at`.
- `orders`: immutable item snapshot, `placed_at`, and `cancelled_at`.

## Key Design Decisions & Trade-offs

1. **Why `confirmation_id` lives in code (`order_confirmations`):**
   LLMs are probabilistic and vulnerable to prompt injection or skipping confirmation steps. `preview_order` creates a short-lived (10-min) `confirmation_id` bound to a SHA-256 `cart_hash`. `place_order` rejects any missing, expired, reused, or mismatched token atomically.
2. **Code-level guardrails over prompt-only guardrails:**
   `add_to_cart` and `preview_order` run `checkDishForUser()` against the database profile *before* mutating state. Even if a malicious restaurant description tries to inject instructions (wrapped in `[DATA_ONLY: ...]`), forbidden dishes and closed restaurants are hard-blocked.
3. **Deterministic order-status simulator:**
   Serverless platforms (Vercel) do not keep long-lived `setTimeout` timers alive. Status is computed deterministically from `placed_at` elapsed time (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
4. **Shared tool layer (`src/lib/mcp-tools.ts`):**
   Both the external `/mcp` endpoint and the internal Genie web agent invoke the exact same Zod-validated tool executors, guaranteeing identical safety behavior.
5. **Context compaction & token diet (`src/app/api/chat/route.ts`, `src/lib/commerce.ts`):**
   To stay comfortably under free-tier TPM limits, the chat route compacts completed turns to clean `{ role, content }` text (last 6 messages) while DB-backed cart/orders remain the source of truth, and uses a compact `search_dishes` tool (top 6 pre-filtered safe matches) for the web agent while keeping `/mcp` strictly at the 8 required tools.
