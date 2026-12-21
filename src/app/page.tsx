"use client";

import { useChat } from "ai/react";
import { useCallback, useEffect, useState } from "react";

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

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string>("");
  const [cart, setCart] = useState<CartState | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [diet, setDiet] = useState<UserProfile["diet"]>("veg");
  const [city, setCity] = useState("Bengaluru");
  const [allergens, setAllergens] = useState("peanut");
  const [budget, setBudget] = useState(500);

  const fetchCart = useCallback(async (authToken?: string) => {
    const headers: HeadersInit = {};
    if (authToken) headers["Authorization"] = `Bearer ${authToken}`;
    const res = await fetch("/api/cart", { headers });
    if (res.ok) {
      setCart(await res.json());
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
          await fetchCart();
        }
      } finally {
        setAuthLoading(false);
      }
    })();
  }, [fetchCart]);

  const { messages, input, handleInputChange, handleSubmit, isLoading } = useChat({
    api: "/api/chat",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    onFinish: () => {
      fetchCart(token || undefined);
    },
  });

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
          setUser(newUser);
          await fetchCart(newToken);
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
            <span>Twiggy Genie</span>
            <span className="badge">MCP + Guardrails</span>
          </div>
          {user && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span className="muted">
                {user.city} · {user.diet}
                {user.allergens.length > 0 ? ` · no ${user.allergens.join(", ")}` : ""}
              </span>
              <button
                className="btn-ghost"
                onClick={() => {
                  setUser(null);
                  setToken("");
                  setCart(null);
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
            <div className="card" style={{ width: "100%", maxWidth: 420, display: "grid", gap: 12 }}>
              <h2 style={{ fontSize: 18 }}>Start a Twiggy Genie session</h2>
              <p className="muted">
                Configure your dietary profile. All allergen, diet, closed-restaurant, and ₹2,000 rules are enforced in backend code.
              </p>
              <label className="muted">
                City
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  style={{ width: "100%", marginTop: 4, padding: 8, borderRadius: 8, background: "#111827", color: "#fff", border: "1px solid #374151" }}
                >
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
                  style={{ width: "100%", marginTop: 4, padding: 8, borderRadius: 8, background: "#111827", color: "#fff", border: "1px solid #374151" }}
                >
                  <option value="veg">veg</option>
                  <option value="jain">jain</option>
                  <option value="eggetarian">eggetarian</option>
                  <option value="nonveg">nonveg</option>
                </select>
              </label>
              <label className="muted">
                Allergens (comma separated)
                <input
                  value={allergens}
                  onChange={(e) => setAllergens(e.target.value)}
                  placeholder="peanut, shellfish"
                  style={{ width: "100%", marginTop: 4, padding: 8, borderRadius: 8, background: "#111827", color: "#fff", border: "1px solid #374151" }}
                />
              </label>
              <label className="muted">
                Default budget (₹)
                <input
                  type="number"
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  style={{ width: "100%", marginTop: 4, padding: 8, borderRadius: 8, background: "#111827", color: "#fff", border: "1px solid #374151" }}
                />
              </label>
              <button className="btn" onClick={startQuickSession} disabled={authLoading}>
                {authLoading ? "Starting..." : "Start Ordering →"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="messages">
              {messages.length === 0 && (
                <div className="card">
                  <p style={{ fontWeight: 600, marginBottom: 6 }}>Try asking Genie:</p>
                  <p className="muted">
                    • &ldquo;order something spicy under ₹300 that arrives in 30 minutes&rdquo;
                  </p>
                  <p className="muted">• &ldquo;something nice&rdquo; (tests clarifying question)</p>
                  <p className="muted">• &ldquo;order 10 paneer biryanis&rdquo; (tests ₹2,000 guard)</p>
                </div>
              )}

              {messages.map((m) => (
                <div key={m.id} className={`msg ${m.role === "user" ? "user" : "assistant"}`}>
                  <div>{m.content}</div>
                  {m.toolInvocations?.map((ti) => (
                    <div key={ti.toolCallId} className="tool-pill">
                      <strong>tool:</strong> {ti.toolName}({JSON.stringify(ti.args)}) → {ti.state}
                    </div>
                  ))}
                </div>
              ))}
              {isLoading && <div className="muted">Genie is thinking...</div>}
            </div>

            <form className="composer" onSubmit={handleSubmit}>
              <input
                value={input}
                onChange={handleInputChange}
                placeholder="Ask Genie to find or order food..."
                disabled={isLoading}
              />
              <button className="btn" type="submit" disabled={isLoading || !input.trim()}>
                Send
              </button>
            </form>
          </>
        )}
      </main>

      <aside className="cart-col">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ fontSize: 15 }}>Live Cart</h3>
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
                  <div style={{ fontWeight: 600 }}>
                    {item.quantity}x {item.name}
                  </div>
                  <div className="muted">{item.restaurantName}</div>
                </div>
                <div>₹{item.lineTotal}</div>
              </div>
            ))}
            <hr style={{ borderColor: "#1f2937" }} />
            <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
              <span>Total</span>
              <span>₹{cart.totalAmount}</span>
            </div>
            <div className="muted">Estimated ETA: {cart.estimatedEtaMinutes} min</div>
            {cart.requiresHighValueConfirm && (
              <div style={{ fontSize: 12, color: "#fca5a5" }}>
                ⚠ High-value order (&gt; ₹2,000): requires explicit confirmation.
              </div>
            )}
          </div>
        )}

        <div className="card muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 600, color: "#f3f4f6", marginBottom: 4 }}>MCP Endpoint</div>
          <code>/mcp</code> (Streamable HTTP)
          <br />
          Auth: <code>Authorization: Bearer &lt;token&gt;</code>
        </div>
      </aside>
    </div>
  );
}
