"use client";

import { useChat } from "ai/react";
import { useCallback, useEffect, useRef, useState } from "react";

interface UserProfile {
  id: string;
  name: string;
  city: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  defaultBudget: number;
}

interface CartItem {
  dishId: string;
  name: string;
  restaurantName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  etaMinutes: number;
}

interface CartState {
  itemCount: number;
  totalAmount: number;
  estimatedEtaMinutes: number;
  requiresHighValueConfirm: boolean;
  items: CartItem[];
}

interface OrderState {
  id: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  canCancel: boolean;
  totalAmount: number;
  estimatedEtaMinutes: number;
  placedAt: string;
  items: Array<{ dishId: string; name: string; quantity: number }>;
}

const ORDER_STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

const DIET_RULES: Record<UserProfile["diet"], string> = {
  veg: "Vegetarian only — meat, fish & eggs blocked in code.",
  jain: "Strictly Jain-friendly veg dishes only — eggs, meat & non-Jain items blocked.",
  eggetarian: "Veg + egg allowed — meat & fish blocked in code.",
  nonveg: "All dishes allowed except your listed allergens.",
};

const QUICK_PROMPTS = [
  "order something spicy under ₹300 that arrives in 30 minutes",
  "something nice",
  "order 10 paneer biryanis",
  "what's my usual?",
];

/** Renders basic **bold** markdown cleanly without external dependencies. */
function renderFormattedText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} style={{ color: "#f8fafc", fontWeight: 600 }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string>("");
  const [cart, setCart] = useState<CartState | null>(null);
  const [orders, setOrders] = useState<OrderState[]>([]);
  const [authLoading, setAuthLoading] = useState(true);

  const [diet, setDiet] = useState<UserProfile["diet"]>("veg");
  const [city, setCity] = useState("Bengaluru");
  const [allergens, setAllergens] = useState("peanut");
  const [budget, setBudget] = useState(500);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const fetchCart = useCallback(async (authToken?: string) => {
    const headers: HeadersInit = {};
    if (authToken) headers["Authorization"] = `Bearer ${authToken}`;
    const res = await fetch("/api/cart", { headers });
    if (res.ok) {
      setCart(await res.json());
    }
  }, []);

  const fetchOrders = useCallback(async (authToken?: string) => {
    const headers: HeadersInit = {};
    if (authToken) headers["Authorization"] = `Bearer ${authToken}`;
    const res = await fetch("/api/orders", { headers });
    if (res.ok) {
      const data = await res.json();
      setOrders(data.orders ?? []);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
          await Promise.all([fetchCart(), fetchOrders()]);
        }
      } finally {
        setAuthLoading(false);
      }
    })();
  }, [fetchCart, fetchOrders]);

  useEffect(() => {
    if (!user) return;
    const hasActive = orders.some(
      (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      fetchOrders(token || undefined);
    }, 10000);
    return () => clearInterval(timer);
  }, [user, orders, token, fetchOrders]);

  const { messages, setMessages, input, setInput, handleInputChange, handleSubmit, isLoading, error, reload } = useChat({
    api: "/api/chat",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    onFinish: () => {
      fetchCart(token || undefined);
      fetchOrders(token || undefined);
    },
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  async function startQuickSession() {
    setAuthLoading(true);
    try {
      const allergenList = allergens
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean);
      const res = await fetch("/api/eval/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet,
          city,
          allergens: allergenList,
          budget: Number(budget) || 500,
        }),
      });
      if (res.ok) {
        const { token: newToken } = await res.json();
        setToken(newToken);
        const meRes = await fetch("/api/auth/me", {
          headers: { Authorization: `Bearer ${newToken}` },
        });
        if (meRes.ok) {
          const { user: newUser } = await meRes.json();
          setMessages([]);
          setUser(newUser);
          await Promise.all([fetchCart(newToken), fetchOrders(newToken)]);
        }
      }
    } finally {
      setAuthLoading(false);
    }
  }

  return (
    <div className="app-shell">
      <main className="chat-col">
        <header className="topbar">
          <div className="brand">
            <span className="brand-dot" />
            <span>Twiggy Genie</span>
            <span className="badge">MCP · Guardrails</span>
          </div>
          {user && (
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <span className="profile-chip">
                {user.city} · {user.diet}
                {user.allergens.length > 0 ? ` · no ${user.allergens.join(", ")}` : ""}
              </span>
              <button
                className="btn-ghost"
                onClick={() => {
                  setUser(null);
                  setToken("");
                  setCart(null);
                  setOrders([]);
                  setMessages([]);
                }}
              >
                Switch profile
              </button>
            </div>
          )}
        </header>

        {!user ? (
          <div
            style={{
              flex: 1,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 24,
            }}
          >
            <div className="setup-card">
              <div>
                <h2 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em", marginBottom: 6 }}>
                  Order safely over MCP
                </h2>
                <p className="muted" style={{ lineHeight: 1.5 }}>
                  Configure your dietary profile. Allergen, diet, closed-restaurant, and ₹2,000 confirmation rules are enforced in backend code.
                </p>
              </div>
              <label className="muted">
                City
                <select value={city} onChange={(e) => setCity(e.target.value)} className="field-input">
                  {["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="muted">
                Diet
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as UserProfile["diet"])}
                  className="field-input"
                >
                  <option value="veg">veg</option>
                  <option value="jain">jain</option>
                  <option value="eggetarian">eggetarian</option>
                  <option value="nonveg">nonveg</option>
                </select>
                <div style={{ fontSize: 12, color: "#fdba74", marginTop: 6 }}>
                  {DIET_RULES[diet]}
                </div>
              </label>
              <label className="muted">
                Allergens (comma separated)
                <input
                  value={allergens}
                  onChange={(e) => setAllergens(e.target.value)}
                  placeholder="peanut, shellfish"
                  className="field-input"
                />
              </label>
              <label className="muted">
                Default budget (₹)
                <input
                  type="number"
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="field-input"
                />
              </label>
              <button className="btn" style={{ padding: "12px 18px", fontSize: 14, marginTop: 4 }} onClick={startQuickSession} disabled={authLoading}>
                {authLoading ? "Starting session..." : "Start Ordering →"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="messages">
              {messages.length === 0 && (
                <div className="card" style={{ maxWidth: 520, padding: 18 }}>
                  <p style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>Try asking Genie:</p>
                  <div style={{ display: "grid", gap: 6 }}>
                    <p className="muted">• &ldquo;order something spicy under ₹300 that arrives in 30 minutes&rdquo;</p>
                    <p className="muted">• &ldquo;something nice&rdquo; — tests clarifying question</p>
                    <p className="muted">• &ldquo;order 10 paneer biryanis&rdquo; — tests ₹2,000 guard</p>
                    <p className="muted">• &ldquo;what&apos;s my usual?&rdquo; — tests G2 preference memory</p>
                  </div>
                </div>
              )}

              {messages.map((m) => (
                <div key={m.id} className={`msg ${m.role === "user" ? "user" : "assistant"}`}>
                  {m.content ? (
                    <div>{renderFormattedText(m.content)}</div>
                  ) : m.role === "assistant" && m.toolInvocations && m.toolInvocations.length > 0 ? (
                    <div className="muted" style={{ fontSize: 13 }}>
                      Done — executed{" "}
                      {m.toolInvocations.map((t) => t.toolName).join(", ")}. Check your Live Cart &amp; Orders on the right.
                    </div>
                  ) : null}
                  {m.toolInvocations && m.toolInvocations.length > 0 && (
                    <details className="tool-drawer">
                      <summary>
                        ⚡ {m.toolInvocations.length} MCP tool{" "}
                        {m.toolInvocations.length === 1 ? "call" : "calls"} ·{" "}
                        {m.toolInvocations.map((t) => t.toolName).join(" → ")}
                      </summary>
                      <div className="tool-list">
                        {m.toolInvocations.map((ti) => (
                          <div key={ti.toolCallId} className="tool-item">
                            <span style={{ color: "#fdba74" }}>{ti.toolName}</span>(
                            {JSON.stringify(ti.args)}) → {ti.state}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              ))}

              {isLoading && (
                <div className="thinking">
                  <span className="thinking-dot" />
                  <span>Genie is thinking...</span>
                </div>
              )}

              {error && (
                <div
                  className="card"
                  style={{
                    maxWidth: 520,
                    background: "rgba(249, 115, 22, 0.1)",
                    borderColor: "rgba(249, 115, 22, 0.4)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div style={{ fontSize: 13, color: "#fed7aa", lineHeight: 1.45 }}>
                    <strong>Busy for a moment (Groq rate limit)</strong> — wait ~15s and retry.
                  </div>
                  <button type="button" className="btn-ghost" onClick={() => reload()}>
                    Retry
                  </button>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="pill-bar">
              {(cart && cart.items.length > 0
                ? [
                    "yes",
                    "make it 2",
                    "swap for something less spicy",
                    ...QUICK_PROMPTS.slice(0, 2),
                  ]
                : orders.some((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED")
                ? ["track my order", "cancel my order", "what's my usual?"]
                : QUICK_PROMPTS
              ).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="pill-btn"
                  onClick={() => setInput(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div className="composer-wrap">
              <form className="composer" onSubmit={handleSubmit}>
                <input
                  value={input}
                  onChange={handleInputChange}
                  placeholder="Ask Genie to find, customize, or track food..."
                  disabled={isLoading}
                />
                <button className="btn" type="submit" disabled={isLoading || !input.trim()}>
                  Send
                </button>
              </form>
            </div>
          </>
        )}
      </main>

      <aside className="cart-col">
        <div className="section-header">
          <h3 className="section-title">Live Cart</h3>
          <button className="btn-ghost" onClick={() => fetchCart(token || undefined)} disabled={!user}>
            Refresh
          </button>
        </div>

        {!cart || cart.items.length === 0 ? (
          <div className="card muted">Your cart is empty.</div>
        ) : (
          <div className="card" style={{ display: "grid", gap: 10 }}>
            {cart.items.map((item) => (
              <div key={item.dishId} style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <div>
                  <div style={{ fontWeight: 600, color: "#f8fafc" }}>
                    {item.quantity}x {item.name}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>{item.restaurantName}</div>
                </div>
                <div style={{ fontWeight: 600 }}>₹{item.lineTotal}</div>
              </div>
            ))}
            <hr style={{ borderColor: "rgba(255,255,255,0.08)", borderTop: 0 }} />
            <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: 15 }}>
              <span>Total</span>
              <span>₹{cart.totalAmount}</span>
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              Estimated ETA: {cart.estimatedEtaMinutes} min
            </div>
            {cart.requiresHighValueConfirm && (
              <div
                style={{
                  fontSize: 12,
                  color: "#fca5a5",
                  background: "rgba(239,68,68,0.12)",
                  border: "1px solid rgba(239,68,68,0.3)",
                  padding: "6px 8px",
                  borderRadius: 8,
                }}
              >
                ⚠ High-value order (&gt; ₹2,000): explicit confirmation required.
              </div>
            )}
          </div>
        )}

        <div className="section-header" style={{ marginTop: 6 }}>
          <h3 className="section-title">Live Orders</h3>
          <button className="btn-ghost" onClick={() => fetchOrders(token || undefined)} disabled={!user}>
            Refresh
          </button>
        </div>

        {orders.length === 0 ? (
          <div className="card muted">No orders placed yet.</div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {orders.map((order) => {
              const stepIdx = ORDER_STEPS.indexOf(
                order.status as (typeof ORDER_STEPS)[number]
              );
              return (
                <div key={order.id} className="card" style={{ display: "grid", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                    <span style={{ fontWeight: 700 }}>{order.id}</span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        padding: "2px 8px",
                        borderRadius: 999,
                        background:
                          order.status === "CANCELLED"
                            ? "rgba(239,68,68,0.15)"
                            : "rgba(16,185,129,0.14)",
                        color: order.status === "CANCELLED" ? "#fca5a5" : "#6ee7b7",
                      }}
                    >
                      {order.status}
                    </span>
                  </div>
                  <div className="progress-track">
                    {ORDER_STEPS.map((step, i) => (
                      <div
                        key={step}
                        className={`progress-seg ${
                          order.status === "CANCELLED"
                            ? "cancelled"
                            : i <= stepIdx
                            ? "active"
                            : ""
                        }`}
                      />
                    ))}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    ₹{order.totalAmount} · ETA {order.estimatedEtaMinutes} min
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="card muted" style={{ fontSize: 12, lineHeight: 1.6, marginTop: "auto" }}>
          <div style={{ fontWeight: 600, color: "#f8fafc", marginBottom: 4 }}>Remote MCP Server</div>
          <code>/mcp</code> (Streamable HTTP)
          <br />
          <code>Authorization: Bearer &lt;token&gt;</code>
        </div>
      </aside>
    </div>
  );
}
