"use client";

import { useChat } from "ai/react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  Flame,
  Loader,
  Lock,
  MapPin,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Square,
  SquarePen,
  Store,
  Utensils,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { speakText, stopSpeaking } from "@/lib/speech";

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
  status:
    | "PLACED"
    | "ACCEPTED"
    | "PREPARING"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "CANCELLED";
  canCancel: boolean;
  totalAmount: number;
  estimatedEtaMinutes: number;
  placedAt: string;
  items: Array<{ dishId: string; name: string; quantity: number }>;
}

interface DishCardData {
  id: string;
  name: string;
  restaurant?: string;
  price: number;
  etaMin?: number;
  etaMinutes?: number;
  spice?: number;
  spiceLevel?: number;
  rating?: number;
  safeForUser?: boolean;
  blockedReason?: string | null;
}

const ORDER_STEPS = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

const DIET_RULES: Record<UserProfile["diet"], string> = {
  veg: "Vegetarian only — meat, fish & eggs blocked in code.",
  jain: "Strictly Jain-friendly veg dishes only — eggs, meat & non-Jain items blocked.",
  eggetarian: "Veg + egg allowed — meat & fish blocked in code.",
  nonveg: "All dishes allowed except your listed allergens.",
};

const HERO_PILL_DISHES = [
  { name: "Paneer Tikka", diet: "Veg", img: "/dishes/paneer-tikka.jpg", color: "var(--ok)" },
  { name: "Mushroom Tikka", diet: "Veg", img: "/dishes/mushroom-tikka.jpg", color: "var(--ok)" },
  { name: "Masala Dosa", diet: "Veg", img: "/dishes/masala-dosa.jpg", color: "var(--ok)" },
  { name: "Egg Fried Rice", diet: "Eggetarian", img: "/dishes/egg-fried-rice.jpg", color: "var(--amber)" },
  { name: "Paneer Biryani", diet: "Veg", img: "/dishes/paneer-biryani.jpg", color: "var(--ok)" },
] as const;

function getDishImage(name: string): string | null {
  const n = name.toLowerCase();
  if (n.includes("egg fried rice") || n.includes("fried rice")) return "/dishes/egg-fried-rice.jpg";
  if (n.includes("seekh") || n.includes("kebab") || n.includes("kabab")) return "/dishes/egg-seekh-kebab.jpg";
  if (n.includes("mushroom")) return "/dishes/mushroom-tikka.jpg";
  if (n.includes("dosa")) return "/dishes/masala-dosa.jpg";
  if (n.includes("biryani")) return "/dishes/paneer-biryani.jpg";
  if (n.includes("paneer") || n.includes("tikka")) return "/dishes/paneer-tikka.jpg";
  return null;
}

function stripMarkdownTables(text: string): string {
  return text
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("|")) return false;
      if (/^\d+\.\s+/.test(trimmed)) return false;
      if (/^[-*•]\s+/.test(trimmed)) return false;
      if (trimmed.includes("₹") && /\bmin\b/i.test(trimmed)) return false;
      return true;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractSuggestedChoices(text: string): string[] {
  const choices: string[] = [];
  for (const line of text.split("\n")) {
    const match = line.trim().match(/^(?:[-*•]|\d+\.)\s+\*\*([^*]+)\*\*/);
    if (match && match[1]) {
      const label = match[1].trim();
      if (label.length >= 2 && label.length <= 40 && !choices.includes(label)) {
        choices.push(label);
      }
    }
  }
  return choices.slice(0, 5);
}

function getMealPrompt(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return "Breakfast ideas for me";
  if (hour >= 11 && hour < 16) return "Lunch ideas for me";
  if (hour >= 16 && hour < 19) return "Evening snacks for me";
  return "Dinner ideas for me";
}

const DEFAULT_PROMPTS = [
  "order something spicy under ₹300 that arrives in 30 minutes",
  "order 10 paneer biryanis",
  "what's my usual?",
];

function renderInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={idx}
          style={{
            background: "rgba(18,43,38,0.08)",
            padding: "1px 5px",
            borderRadius: 5,
            fontSize: "0.88em",
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function renderFormattedText(text: string) {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (
      line.startsWith("|") &&
      i + 1 < lines.length &&
      lines[i + 1].trim().startsWith("|---")
    ) {
      const headers = line
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(
          lines[i]
            .split("|")
            .map((c) => c.trim())
            .filter(Boolean)
        );
        i++;
      }
      blocks.push(
        <div key={`tbl-${i}`} style={{ overflowX: "auto", margin: "8px 0" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 12.5,
              border: "1px solid rgba(18,43,38,0.14)",
            }}
          >
            <thead>
              <tr style={{ background: "rgba(18,43,38,0.06)" }}>
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    style={{
                      textAlign: "left",
                      padding: "6px 10px",
                      borderBottom: "1px solid rgba(18,43,38,0.14)",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr
                  key={ri}
                  style={{ borderBottom: "1px solid rgba(18,43,38,0.07)" }}
                >
                  {r.map((cell, ci) => (
                    <td
                      key={ci}
                      style={{ padding: "6px 10px", whiteSpace: "nowrap" }}
                    >
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (line.startsWith("- ")) {
      blocks.push(
        <div key={`li-${i}`} style={{ paddingLeft: 12, margin: "2px 0" }}>
          <span style={{ color: "var(--crimson)", marginRight: 6 }}>•</span>
          {renderInline(line.slice(2))}
        </div>
      );
    } else if (line === "") {
      blocks.push(<div key={`sp-${i}`} style={{ height: 6 }} />);
    } else {
      blocks.push(<div key={`p-${i}`}>{renderInline(line)}</div>);
    }
    i++;
  }
  return blocks;
}

function extractDishCards(
  toolInvocations?: Array<{
    toolName: string;
    state: string;
    result?: unknown;
  }>
): DishCardData[] {
  if (!toolInvocations) return [];
  const cards: DishCardData[] = [];
  for (const ti of toolInvocations) {
    if (ti.state !== "result" || !ti.result || typeof ti.result !== "object") {
      continue;
    }
    const r = ti.result as { dishes?: DishCardData[] };
    if (
      (ti.toolName === "search_dishes" || ti.toolName === "get_menu") &&
      Array.isArray(r.dishes)
    ) {
      for (const d of r.dishes.slice(0, 6)) {
        if (d.id && d.name && typeof d.price === "number") {
          cards.push(d);
        }
      }
    }
  }
  return cards.slice(0, 6);
}

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string>("");
  const [cart, setCart] = useState<CartState | null>(null);
  const [orders, setOrders] = useState<OrderState[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"chat" | "orders" | "profile">(
    "chat"
  );
  const [bagOpen, setBagOpen] = useState(false);

  const [authMode, setAuthMode] = useState<"quick" | "signup" | "login">("quick");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authName, setAuthName] = useState("");
  const [authAddress, setAuthAddress] = useState("");
  const [authError, setAuthError] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState("");

  const [diet, setDiet] = useState<UserProfile["diet"]>("veg");
  const [city, setCity] = useState("Bengaluru");
  const [cityMenuOpen, setCityMenuOpen] = useState(false);
  const [heroDishIdx, setHeroDishIdx] = useState(0);
  const [heroPillPaused, setHeroPillPaused] = useState(false);
  const [allergens, setAllergens] = useState("peanut");
  const [allergenDraft, setAllergenDraft] = useState("");
  const [budget, setBudget] = useState(500);

  const [retryCountdown, setRetryCountdown] = useState(0);
  const [voiceMode, setVoiceMode] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [micError, setMicError] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const fetchCart = useCallback(async (authToken?: string) => {
    const headers: HeadersInit = {};
    if (authToken) headers["Authorization"] = `Bearer ${authToken}`;
    const res = await fetch("/api/cart", { headers });
    if (res.ok) setCart(await res.json());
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
    setCity(user.city);
    setDiet(user.diet);
    setAllergens(user.allergens.join(", "));
    setBudget(user.defaultBudget);
    const hasActive = orders.some(
      (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      fetchOrders(token || undefined);
    }, 10000);
    return () => clearInterval(timer);
  }, [user, orders, token, fetchOrders]);

  const {
    messages,
    setMessages,
    input,
    setInput,
    append,
    handleInputChange,
    handleSubmit,
    isLoading,
    error,
    reload,
  } = useChat({
    api: "/api/chat",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    onFinish: (message) => {
      fetchCart(token || undefined);
      fetchOrders(token || undefined);
      if (voiceMode && message.content) {
        speakText(message.content);
      }
    },
  });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  useEffect(() => {
    if (user || heroPillPaused) return;
    const id = setInterval(() => {
      setHeroDishIdx((prev) => (prev + 1) % HERO_PILL_DISHES.length);
    }, 3000);
    return () => clearInterval(id);
  }, [user, heroPillPaused]);

  useEffect(() => {
    if (!error) {
      setRetryCountdown(0);
      return;
    }
    setRetryCountdown(15);
    const id = setInterval(() => {
      setRetryCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [error]);

  async function handleAuthSubmit() {
    setAuthError("");
    setAuthLoading(true);
    try {
      const allergenList = allergens
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean);
      const endpoint =
        authMode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const payload =
        authMode === "login"
          ? { email: authEmail, password: authPassword }
          : {
              email: authEmail,
              password: authPassword,
              name: authName.trim() || "Twiggy User",
              address: authAddress.trim() || `${city} Central`,
              city,
              diet,
              allergens: allergenList,
              defaultBudget: Number(budget) || 500,
            };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data.error || "Authentication failed. Please try again.");
        return;
      }
      setToken(data.token || "");
      setUser(data.user);
      setMessages([]);
      setActiveTab("chat");
      await Promise.all([fetchCart(data.token), fetchOrders(data.token)]);
    } catch {
      setAuthError("Network error. Please try again.");
    } finally {
      setAuthLoading(false);
    }
  }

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
          setActiveTab("chat");
          await Promise.all([fetchCart(newToken), fetchOrders(newToken)]);
        }
      }
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleDirectAddToCart(dishId: string) {
    try {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      });
      if (res.ok) {
        await fetchCart(token);
        setBagOpen(true);
      }
    } catch (err) {
      console.error("Direct add to cart failed:", err);
    }
  }

  async function handleUpdateCartQty(dishId: string, delta: number) {
    try {
      const res = await fetch("/api/cart", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ dish_id: dishId, delta }),
      });
      if (res.ok) {
        await fetchCart(token);
      }
    } catch (err) {
      console.error("Update cart quantity failed:", err);
    }
  }

  async function handleCancelOrder(orderId: string) {
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        await fetchOrders(token);
      }
    } catch (err) {
      console.error("Cancel order failed:", err);
    }
  }

  async function handleClearCart() {
    try {
      const res = await fetch("/api/cart", {
        method: "DELETE",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        await fetchCart(token);
      }
    } catch (err) {
      console.error("Clear cart failed:", err);
    }
  }

  async function handleCheckoutCart() {
    try {
      const res = await fetch("/api/cart/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          high_value_confirmed: Boolean(cart?.requiresHighValueConfirm),
        }),
      });
      if (res.ok) {
        await Promise.all([fetchCart(token), fetchOrders(token)]);
        setBagOpen(false);
        setActiveTab("orders");
      }
    } catch (err) {
      console.error("Checkout failed:", err);
    }
  }

  async function toggleMicRecording() {
    setMicError("");
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const formData = new FormData();
        formData.append("file", blob, "recording.webm");
        const res = await fetch("/api/transcribe", {
          method: "POST",
          body: formData,
        });
        if (res.ok) {
          const { text } = (await res.json()) as { text?: string };
          if (text) {
            setInput(text);
          }
        } else {
          setMicError("Could not transcribe audio. Try again.");
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setMicError("Microphone permission denied.");
    }
  }

  function sendQuickPrompt(text: string) {
    if (isLoading) return;
    append({ role: "user", content: text });
  }

  const hasActiveOrder = orders.some(
    (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
  );

  const dynamicPills =
    cart && cart.items.length > 0
      ? ["Confirm & Place Order", "Make it 2", "Swap for something less spicy"]
      : hasActiveOrder
      ? ["Track my order", "Cancel my order", "What's my usual?"]
      : [
          "order something spicy under ₹300 that arrives in 30 minutes",
          getMealPrompt(),
          "order 10 paneer biryanis",
          "what's my usual?",
        ];

  return (
    <div>
      {/* Floating top nav (hidden on logged-out Auth hero so split-screen goes full-bleed) */}
      {user && (
      <header className="topbar">
        <button
          type="button"
          className="brand"
          onClick={() => {
            setActiveTab("chat");
            setMessages([]);
            stopSpeaking();
          }}
          title="Back to empty Genie Chat"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: 0,
            background: "transparent",
            border: "none",
            boxShadow: "none",
            cursor: "pointer",
            transition: "opacity 140ms ease-out",
          }}
          onMouseEnter={(e) => { e.currentTarget.style.opacity = "0.8"; }}
          onMouseLeave={(e) => { e.currentTarget.style.opacity = "1"; }}
        >
          <span
            style={{
              fontFamily: "var(--font-display)",
              fontSize: 20,
              fontWeight: 700,
              color: "var(--pine)",
              letterSpacing: "-0.02em",
              lineHeight: 1,
            }}
          >
            twiggy<span style={{ color: "var(--crimson)" }}>.</span>
          </span>
          <span
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: 11,
              padding: "2px 8px",
              borderRadius: 999,
              background: "var(--cream)",
              border: "1px solid var(--border)",
              color: "var(--muted)",
            }}
          >
            genie
          </span>
        </button>

        {user && (
          <nav className="nav-pills">
            <button
              className={`nav-tab ${activeTab === "chat" ? "active" : ""}`}
              onClick={() => setActiveTab("chat")}
            >
              Genie Chat
            </button>
            <button
              className={`nav-tab ${activeTab === "orders" ? "active" : ""}`}
              onClick={() => setActiveTab("orders")}
            >
              Orders{orders.length > 0 ? ` (${orders.length})` : ""}
            </button>
            <button
              className={`nav-tab ${activeTab === "profile" ? "active" : ""}`}
              onClick={() => setActiveTab("profile")}
            >
              Profile
            </button>
          </nav>
        )}

        <div className="nav-right">
          {user && (
            <>
              <span className="profile-chip" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <ShieldCheck size={13} style={{ color: "var(--ok)", flexShrink: 0 }} />
                {user.city} ·{" "}
                {user.diet === "nonveg"
                  ? "Non-Veg"
                  : user.diet.charAt(0).toUpperCase() + user.diet.slice(1)}
                {user.allergens.length > 0
                  ? ` · No ${user.allergens.join(", ")}`
                  : ""}
              </span>
              <button className="bag-btn" onClick={() => setBagOpen(true)}>
                <ShoppingBag size={14} />
                <span>
                  Bag ({cart?.itemCount ?? 0}) · ₹{cart?.totalAmount ?? 0}
                </span>
              </button>
            </>
          )}
        </div>
      </header>
      )}

      {/* Logged-out Hero */}
      {!user ? (
        <div className="hero-wrap" style={{ height: "100dvh", overflow: "hidden" }}>
          <section
            className="hero-left"
            style={{
              position: "relative",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              minHeight: "100dvh",
              padding: "40px 48px",
            }}
          >
            <img
              src="/dishes/hero.jpg"
              alt="Overhead spread of Indian dishes"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "center",
                pointerEvents: "none",
                zIndex: 0,
              }}
            />
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                background:
                  "linear-gradient(180deg, rgba(18, 43, 38, 0.90) 0%, rgba(18, 43, 38, 0.72) 48%, rgba(18, 43, 38, 0.88) 100%)",
                pointerEvents: "none",
                zIndex: 1,
              }}
            />

            {/* Organic curved SVG separator matching Stitch OnboardingAuth */}
            <svg
              aria-hidden="true"
              className="hero-curve"
              viewBox="0 0 80 800"
              preserveAspectRatio="none"
              style={{
                position: "absolute",
                top: 0,
                right: -2,
                height: "100%",
                width: 72,
                color: "var(--cream)",
                pointerEvents: "none",
                zIndex: 3,
              }}
            >
              <path
                d="M80,0 L80,800 L18,800 C50,600 -8,420 36,200 C56,96 44,32 18,0 Z"
                fill="currentColor"
              />
            </svg>

            <div style={{ position: "relative", zIndex: 2, display: "flex", alignItems: "center", gap: 10 }}>
              <span
                style={{
                  fontFamily: "var(--font-display)",
                  fontSize: 32,
                  fontWeight: 700,
                  color: "var(--cream-card)",
                  letterSpacing: "-0.02em",
                  lineHeight: 1,
                }}
              >
                twiggy
                <span
                  style={{
                    display: "inline-block",
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: "var(--crimson)",
                    marginLeft: 3,
                  }}
                />
              </span>
              <span
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: 12,
                  padding: "3px 10px",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.08)",
                  border: "1px solid rgba(255,255,255,0.16)",
                  color: "var(--cream-card)",
                }}
              >
                genie
              </span>
            </div>

            <div style={{ position: "relative", zIndex: 2, maxWidth: 480 }}>
              <h1 className="hero-title">
                Order food safely from your favorite AI assistant.
              </h1>
              <p className="hero-sub">
                Say what you crave in plain English or Hinglish—spicy, Jain, under
                ₹300, peanut-free, arriving fast across 6 Indian cities.
              </p>

              <div
                style={{
                  display: "flex",
                  flexWrap: "nowrap",
                  gap: 14,
                  marginTop: 22,
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: "var(--cream-card)",
                  opacity: 0.95,
                  whiteSpace: "nowrap",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <ShieldCheck size={14} style={{ color: "#6EE7B7", flexShrink: 0 }} />
                  Allergen &amp; diet locks
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Lock size={14} style={{ color: "#FBBF24", flexShrink: 0 }} />
                  ₹2,000 re-confirmation
                </span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <Store size={14} style={{ color: "#6EE7B7", flexShrink: 0 }} />
                  Verified open kitchens
                </span>
              </div>
            </div>

            <div style={{ position: "relative", zIndex: 2, display: "flex", flexDirection: "column", gap: 14 }}>
              <div
                className="slot-pill"
                onMouseEnter={() => setHeroPillPaused(true)}
                onMouseLeave={() => setHeroPillPaused(false)}
                aria-live="polite"
              >
                {HERO_PILL_DISHES.map((dish, idx) => {
                  const isActive = idx === heroDishIdx;
                  const isExit =
                    idx ===
                    (heroDishIdx - 1 + HERO_PILL_DISHES.length) %
                      HERO_PILL_DISHES.length;
                  return (
                    <div
                      key={dish.name}
                      className={`slot-pill-item${isActive ? " active" : isExit ? " exit" : ""}`}
                    >
                      <img
                        src={dish.img}
                        alt={dish.name}
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 999,
                          objectFit: "cover",
                          flexShrink: 0,
                        }}
                      />
                      <span
                        title={dish.diet}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          width: 14,
                          height: 14,
                          border: `1px solid ${dish.color}`,
                          borderRadius: 3,
                          flexShrink: 0,
                        }}
                      >
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 999,
                            background: dish.color,
                          }}
                        />
                      </span>
                      <span>{dish.name}</span>
                    </div>
                  );
                })}
              </div>

              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 12,
                  color: "rgba(250, 248, 244, 0.85)",
                }}
              >
                <MapPin size={14} style={{ color: "var(--crimson)" }} />
                Bengaluru · Mumbai · Delhi · Hyderabad · Chennai · Pune
              </div>
            </div>
          </section>

          <section className="hero-right" style={{ height: "100dvh", overflowY: "auto" }}>
            <div className="setup-card" style={{ maxWidth: 540, width: "100%", padding: 24, gap: 12 }}>
              <div
                style={{
                  display: "inline-flex",
                  gap: 4,
                  padding: 4,
                  borderRadius: 999,
                  background: "var(--cream)",
                  border: "1px solid var(--border)",
                  width: "fit-content",
                }}
              >
                {(
                  [
                    { id: "quick", label: "Quick Demo" },
                    { id: "signup", label: "Sign Up" },
                    { id: "login", label: "Log In" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`diet-pill ${authMode === tab.id ? "active" : ""}`}
                    style={{ borderRadius: 999, border: "none", padding: "6px 14px" }}
                    onClick={() => {
                      setAuthMode(tab.id);
                      setAuthError("");
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div>
                <h2
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    letterSpacing: "-0.02em",
                  }}
                >
                  {authMode === "login"
                    ? "Welcome back"
                    : authMode === "signup"
                      ? "Create your account"
                      : "Set your dietary profile"}
                </h2>
                <p className="muted" style={{ marginTop: 4 }}>
                  {authMode === "login"
                    ? "Sign in to continue ordering safely."
                    : "Guardrails activate automatically before any dish enters your bag."}
                </p>
              </div>

              {authMode === "signup" && (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                      Name
                      <input
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                        placeholder="Your name"
                        className="field-input"
                        style={{ background: "#FFFFFF" }}
                      />
                    </label>
                    <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                      Email
                      <input
                        type="email"
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="field-input"
                        style={{ background: "#FFFFFF" }}
                      />
                    </label>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, alignItems: "start" }}>
                    <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                      Password
                      <div style={{ position: "relative" }}>
                        <input
                          type={showPassword ? "text" : "password"}
                          value={authPassword}
                          onChange={(e) => setAuthPassword(e.target.value)}
                          placeholder="Min 6 characters"
                          className="field-input"
                          style={{ paddingRight: 40, width: "100%", background: "#FFFFFF" }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          style={{
                            position: "absolute",
                            right: 8,
                            top: "50%",
                            transform: "translateY(-50%)",
                            background: "transparent",
                            border: "none",
                            color: "var(--muted)",
                            cursor: "pointer",
                            display: "inline-flex",
                            padding: 4,
                          }}
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                      {authPassword.length < 6 && (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 500,
                            color: "var(--crimson)",
                            textTransform: "none",
                            letterSpacing: 0,
                          }}
                        >
                          Minimum 6 characters required.
                        </span>
                      )}
                    </label>

                    <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                      Delivery Address
                      <input
                        value={authAddress}
                        onChange={(e) => setAuthAddress(e.target.value)}
                        placeholder="Indiranagar, Bengaluru"
                        className="field-input"
                        style={{ background: "#FFFFFF" }}
                      />
                    </label>
                  </div>
                </>
              )}

              {authMode === "login" && (
                <>
                  <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                    Email
                    <input
                      type="email"
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="field-input"
                      style={{ background: "#FFFFFF" }}
                    />
                  </label>
                  <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                    Password
                    <div style={{ position: "relative" }}>
                      <input
                        type={showPassword ? "text" : "password"}
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="field-input"
                        style={{ paddingRight: 40, width: "100%", background: "#FFFFFF" }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? "Hide password" : "Show password"}
                        style={{
                          position: "absolute",
                          right: 8,
                          top: "50%",
                          transform: "translateY(-50%)",
                          background: "transparent",
                          border: "none",
                          color: "var(--muted)",
                          cursor: "pointer",
                          display: "inline-flex",
                          padding: 4,
                        }}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </label>
                </>
              )}

              {authMode !== "login" && (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div className="field-label" style={{ position: "relative", textTransform: "none", letterSpacing: 0 }}>
                      <span>City</span>
                      <button
                        type="button"
                        className="field-input"
                        onClick={() => setCityMenuOpen((prev) => !prev)}
                        style={{
                          background: "#FFFFFF",
                          textAlign: "left",
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>{city}</span>
                        <ChevronDown
                          size={15}
                          style={{
                            color: "rgba(18, 43, 38, 0.6)",
                            pointerEvents: "none",
                            transform: cityMenuOpen ? "rotate(180deg)" : "none",
                            transition: "transform 160ms ease-out",
                          }}
                        />
                      </button>
                      {cityMenuOpen && (
                        <div
                          role="listbox"
                          aria-label="Select city"
                          style={{
                            position: "absolute",
                            top: "100%",
                            left: 0,
                            right: 0,
                            marginTop: 4,
                            zIndex: 30,
                            background: "#FFFFFF",
                            border: "1px solid var(--border-strong)",
                            borderRadius: "var(--radius-md)",
                            overflow: "hidden",
                            boxShadow: "var(--shadow-md)",
                          }}
                        >
                          {[
                            "Bengaluru",
                            "Mumbai",
                            "Delhi",
                            "Hyderabad",
                            "Chennai",
                            "Pune",
                          ].map((c) => {
                            const active = c === city;
                            return (
                              <button
                                key={c}
                                type="button"
                                role="option"
                                aria-selected={active}
                                onClick={() => {
                                  setCity(c);
                                  setCityMenuOpen(false);
                                }}
                                style={{
                                  width: "100%",
                                  textAlign: "left",
                                  padding: "9px 12px",
                                  border: "none",
                                  cursor: "pointer",
                                  fontSize: 14,
                                  fontWeight: active ? 600 : 400,
                                  background: active ? "var(--pine)" : "#FFFFFF",
                                  color: active ? "var(--cream)" : "var(--pine)",
                                }}
                              >
                                {c}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                      Default Budget (₹)
                      <input
                        type="number"
                        value={budget}
                        onChange={(e) => setBudget(Number(e.target.value))}
                        className="field-input"
                        style={{ background: "#FFFFFF" }}
                      />
                    </label>
                  </div>

                  <div className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                    <span>Diet</span>
                    <div className="diet-pills">
                      {(["veg", "jain", "eggetarian", "nonveg"] as const).map(
                        (d) => (
                          <button
                            key={d}
                            type="button"
                            className={`diet-pill ${diet === d ? "active" : ""}`}
                            style={{ borderRadius: 999 }}
                            onClick={() => setDiet(d)}
                          >
                            {d === "nonveg"
                              ? "Non-Veg"
                              : d.charAt(0).toUpperCase() + d.slice(1)}
                          </button>
                        )
                      )}
                    </div>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        fontSize: 12,
                        fontWeight: 500,
                        color: "var(--ok)",
                        textTransform: "none",
                        letterSpacing: 0,
                      }}
                    >
                      <ShieldCheck size={13} style={{ flexShrink: 0 }} />
                      {DIET_RULES[diet]}
                    </span>
                  </div>

                  <div className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                    <span>Allergens</span>
                    <div
                      className="allergen-chip-box"
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        gap: 6,
                        padding: "6px 10px",
                        borderRadius: "var(--radius-md)",
                        background: "#FFFFFF",
                        border: "1px solid var(--border)",
                      }}
                    >
                      {allergens
                        .split(",")
                        .map((a) => a.trim())
                        .filter(Boolean)
                        .map((chip) => (
                          <span
                            key={chip}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              padding: "2px 8px 2px 10px",
                              borderRadius: 999,
                              background: "var(--cream-card)",
                              border: "1px solid var(--border)",
                              fontSize: 12,
                              fontWeight: 600,
                              color: "var(--pine)",
                            }}
                          >
                            <span>{chip}</span>
                            <button
                              type="button"
                              aria-label={`Remove ${chip}`}
                              onClick={() => {
                                const next = allergens
                                  .split(",")
                                  .map((a) => a.trim())
                                  .filter((a) => a && a !== chip);
                                setAllergens(next.join(", "));
                              }}
                              style={{
                                border: "none",
                                background: "transparent",
                                color: "var(--muted)",
                                cursor: "pointer",
                                display: "inline-flex",
                                padding: 2,
                              }}
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      <input
                        className="allergen-inline-input"
                        value={allergenDraft}
                        onChange={(e) => setAllergenDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && allergenDraft.trim()) {
                            e.preventDefault();
                            const val = allergenDraft.trim().toLowerCase();
                            const existing = allergens
                              .split(",")
                              .map((a) => a.trim().toLowerCase())
                              .filter(Boolean);
                            if (!existing.includes(val)) {
                              setAllergens([...existing, val].join(", "));
                            }
                            setAllergenDraft("");
                          } else if (e.key === "Backspace" && !allergenDraft) {
                            const existing = allergens
                              .split(",")
                              .map((a) => a.trim().toLowerCase())
                              .filter(Boolean);
                            if (existing.length > 0) {
                              e.preventDefault();
                              setAllergens(existing.slice(0, -1).join(", "));
                            }
                          }
                        }}
                        placeholder="Type allergen + Enter (e.g. dairy, shellfish)"
                        style={{
                          flex: 1,
                          minWidth: 150,
                          border: "none",
                          background: "transparent",
                          outline: "none",
                          fontSize: 13,
                          color: "var(--pine)",
                          padding: "4px 2px",
                        }}
                      />
                    </div>
                  </div>
                </>
              )}

              {authError && (
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--crimson)",
                    fontWeight: 600,
                  }}
                >
                  {authError}
                </div>
              )}

              <button
                className="btn-primary"
                style={{ borderRadius: 999 }}
                onClick={
                  authMode === "quick" ? startQuickSession : handleAuthSubmit
                }
                disabled={authLoading}
              >
                {authLoading
                  ? "Please wait..."
                  : authMode === "login"
                    ? "Log In"
                    : authMode === "signup"
                      ? "Create Account & Order"
                      : "Start Ordering"}
                <ArrowRight size={16} />
              </button>
            </div>
            <div
              style={{
                position: "fixed",
                bottom: 18,
                right: 24,
                display: "flex",
                alignItems: "center",
                gap: 14,
                color: "var(--muted)",
                zIndex: 20,
              }}
            >
              <a
                href="https://github.com/Varun-Esarapu"
                target="_blank"
                rel="noopener noreferrer"
                title="GitHub"
                aria-label="GitHub"
                style={{ display: "inline-flex", alignItems: "center", color: "inherit", opacity: 0.78 }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55 0-.27-.01-1.17-.02-2.12-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.19-1.49 3.16-1.18 3.16-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14 0 1.54-.01 2.79-.01 3.17 0 .31.21.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
                </svg>
              </a>
              <a
                href="https://e-varun-portfolio.vercel.app/"
                target="_blank"
                rel="noopener noreferrer"
                title="Portfolio"
                aria-label="Portfolio"
                style={{ display: "inline-flex", alignItems: "center", color: "inherit", opacity: 0.78 }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M2 12h20" />
                  <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z" />
                </svg>
              </a>
              <a
                href="mailto:varunesarapu@gmail.com"
                title="Email"
                aria-label="Email"
                style={{ display: "inline-flex", alignItems: "center", color: "inherit", opacity: 0.78 }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect width="20" height="16" x="2" y="4" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
              </a>
            </div>
          </section>
        </div>
      ) : activeTab === "orders" ? (
        <div className="page-container">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div>
              <h2
                style={{
                  fontFamily: "var(--font-display)",
                  fontSize: 28,
                  fontWeight: 600,
                  color: "var(--pine)",
                  letterSpacing: "-0.02em",
                }}
              >
                Live Orders &amp; History
              </h2>
              <p className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                Track active deliveries or review completed orders.
              </p>
            </div>
            <button
              className="btn-outline"
              style={{ borderRadius: 999 }}
              onClick={() => fetchOrders(token || undefined)}
            >
              <RefreshCw size={13} /> Refresh
            </button>
          </div>

          {orders.length === 0 ? (
            <div className="card muted">
              No orders placed yet. Head to Genie Chat to start ordering!
            </div>
          ) : (() => {
            const activeOrders = orders.filter((o) => o.status !== "DELIVERED");
            const pastOrders = orders.filter((o) => o.status === "DELIVERED");

            const renderOrderCard = (order: (typeof orders)[number]) => {
              const stepIdx = ORDER_STEPS.indexOf(
                order.status as (typeof ORDER_STEPS)[number]
              );
              return (
                <div
                  key={order.id}
                  className="card"
                  style={{ display: "grid", gap: 12, background: "#FFFFFF" }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: 12,
                        fontWeight: 500,
                        padding: "3px 10px",
                        borderRadius: 999,
                        background: "var(--cream-card)",
                        border: "1px solid var(--border)",
                        color: "var(--pine)",
                      }}
                    >
                      {order.id}
                    </span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                      <span className="muted" style={{ fontSize: 12, fontWeight: 500 }}>
                        ETA: {order.estimatedEtaMinutes} min
                      </span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: "3px 10px",
                          borderRadius: 999,
                          background:
                            order.status === "CANCELLED"
                              ? "var(--crimson-tint)"
                              : order.status === "PREPARING"
                              ? "var(--amber-soft)"
                              : "var(--ok-soft)",
                          color:
                            order.status === "CANCELLED"
                              ? "var(--crimson)"
                              : order.status === "PREPARING"
                              ? "#78350F"
                              : "var(--ok)",
                        }}
                      >
                        {order.status.replaceAll("_", " ")}
                      </span>
                    </div>
                  </div>

                  {order.status !== "CANCELLED" && (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
                      {ORDER_STEPS.map((step, idx) => {
                        const completed = idx < stepIdx || order.status === "DELIVERED";
                        const isActive = idx === stepIdx && order.status !== "DELIVERED";
                        const barColor = completed
                          ? "var(--ok)"
                          : isActive
                          ? "var(--crimson)"
                          : "var(--border)";
                        return (
                          <div key={step} style={{ display: "grid", gap: 4, minWidth: 0 }}>
                            <div
                              style={{
                                height: 6,
                                borderRadius: 999,
                                background: barColor,
                              }}
                            />
                            <span
                              style={{
                                fontFamily: "var(--font-mono)",
                                fontSize: "clamp(9px, 1.8vw, 11px)",
                                fontWeight: 500,
                                color: completed
                                  ? "var(--ok)"
                                  : isActive
                                  ? "var(--pine)"
                                  : "var(--muted)",
                                whiteSpace: "nowrap",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                              }}
                            >
                              {step.replaceAll("_", " ")}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      paddingTop: 10,
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                      {getDishImage(order.items[0]?.name || "") && (
                        <img
                          src={getDishImage(order.items[0]?.name || "")!}
                          alt={order.items[0]?.name || "Order item"}
                          style={{
                            width: 48,
                            height: 48,
                            borderRadius: 10,
                            objectFit: "cover",
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <div style={{ display: "grid", gap: 3, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: "var(--pine)" }}>
                          {order.items
                            .map((it) => `${it.quantity}× ${it.name}`)
                            .join(", ")}
                        </div>
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            fontSize: 11.5,
                            color: "var(--ok)",
                            fontWeight: 500,
                          }}
                        >
                          <ShieldCheck size={12} style={{ flexShrink: 0 }} />
                          <span>Verified against your dietary &amp; allergen guardrails</span>
                        </div>
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                      <strong
                        style={{
                          fontFamily: "var(--font-display)",
                          fontSize: 22,
                          fontWeight: 700,
                          color: "var(--pine)",
                        }}
                      >
                        ₹{order.totalAmount}
                      </strong>
                      {order.status !== "DELIVERED" && order.status !== "CANCELLED" && (
                        <button
                          type="button"
                          onClick={() => handleCancelOrder(order.id)}
                          style={{
                            padding: "6px 12px",
                            borderRadius: 999,
                            border: "1px solid rgba(217, 56, 72, 0.35)",
                            background: "var(--crimson-tint)",
                            color: "var(--crimson)",
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Cancel order
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            };

            return (
              <div style={{ display: "grid", gap: 20 }}>
                {activeOrders.length > 0 && (
                  <div style={{ display: "grid", gap: 12 }}>
                    {activeOrders.map(renderOrderCard)}
                  </div>
                )}
                {pastOrders.length > 0 && (
                  <div style={{ display: "grid", gap: 12 }}>
                    <h3
                      style={{
                        fontFamily: "var(--font-display)",
                        fontSize: 20,
                        fontWeight: 600,
                        color: "var(--pine)",
                      }}
                    >
                      Past orders
                    </h3>
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                        gap: 12,
                      }}
                    >
                      {pastOrders.map(renderOrderCard)}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      ) : activeTab === "profile" ? (
        <div className="page-container">
          <div className="setup-card" style={{ margin: "0 auto", maxWidth: 520, width: "100%", padding: 24, gap: 14 }}>
            <div>
              <h2
                style={{
                  fontFamily: "var(--font-display)",
                  fontSize: 24,
                  fontWeight: 600,
                  color: "var(--pine)",
                }}
              >
                Profile &amp; Dietary Guardrails
              </h2>
              <p className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                Changes apply immediately to all Genie searches and bag checks.
              </p>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                City
                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="field-input"
                  style={{ background: "#FFFFFF" }}
                >
                  {["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
                Default Budget (₹)
                <input
                  type="number"
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="field-input"
                  style={{ background: "#FFFFFF" }}
                />
              </label>
            </div>

            <div className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
              <span>Diet</span>
              <div className="diet-pills">
                {(["veg", "jain", "eggetarian", "nonveg"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`diet-pill ${diet === d ? "active" : ""}`}
                    style={{ borderRadius: 999 }}
                    onClick={() => setDiet(d)}
                  >
                    {d === "nonveg" ? "Non-Veg" : d.charAt(0).toUpperCase() + d.slice(1)}
                  </button>
                ))}
              </div>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  fontSize: 12,
                  fontWeight: 500,
                  color: "var(--ok)",
                  textTransform: "none",
                  letterSpacing: 0,
                }}
              >
                <ShieldCheck size={13} style={{ flexShrink: 0 }} />
                {DIET_RULES[diet]}
              </span>
            </div>

            <label className="field-label" style={{ textTransform: "none", letterSpacing: 0 }}>
              Allergens (comma separated)
              <input
                value={allergens}
                onChange={(e) => setAllergens(e.target.value)}
                placeholder="peanut, shellfish"
                className="field-input"
                style={{ background: "#FFFFFF" }}
              />
            </label>

            {profileSavedMsg && (
              <div style={{ fontSize: 12, fontWeight: 600, color: "var(--ok)" }}>
                {profileSavedMsg}
              </div>
            )}

            <div style={{ display: "flex", gap: 10, justifyContent: "space-between", flexWrap: "wrap", paddingTop: 4 }}>
              <button
                type="button"
                className="btn-outline"
                style={{ borderRadius: 999 }}
                onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
                  setUser(null);
                  setToken("");
                  setCart(null);
                  setOrders([]);
                  setMessages([]);
                  stopSpeaking();
                }}
              >
                Switch profile
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ borderRadius: 999 }}
                disabled={profileSaving}
                onClick={async () => {
                  setProfileSaving(true);
                  setProfileSavedMsg("");
                  try {
                    const allergenList = allergens
                      .split(",")
                      .map((a) => a.trim())
                      .filter(Boolean);
                    const res = await fetch("/api/auth/me", {
                      method: "PATCH",
                      headers: {
                        "Content-Type": "application/json",
                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                      },
                      body: JSON.stringify({
                        city,
                        diet,
                        allergens: allergenList,
                        defaultBudget: Number(budget) || 500,
                      }),
                    });
                    if (res.ok) {
                      const data = await res.json();
                      setUser(data.user);
                      setProfileSavedMsg("Profile updated!");
                    }
                  } finally {
                    setProfileSaving(false);
                  }
                }}
              >
                {profileSaving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>

          {orders.length > 0 && (
            <div className="setup-card" style={{ margin: "16px auto 0", maxWidth: 520, width: "100%", padding: 20, gap: 10 }}>
              <h3
                style={{
                  fontFamily: "var(--font-display)",
                  fontSize: 18,
                  fontWeight: 600,
                  color: "var(--pine)",
                }}
              >
                Order History ({orders.length})
              </h3>
              <div style={{ display: "grid", gap: 8 }}>
                {orders.map((ord) => (
                  <div
                    key={ord.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      padding: "10px 12px",
                      borderRadius: 12,
                      background: "#FFFFFF",
                      border: "1px solid var(--border)",
                      fontSize: 13,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, color: "var(--pine)" }}>
                        {ord.items.map((it) => `${it.quantity}× ${it.name}`).join(", ")}
                      </div>
                      <div className="muted" style={{ fontSize: 11, fontFamily: "var(--font-mono)" }}>
                        {ord.id} · {ord.status.replaceAll("_", " ")}
                      </div>
                    </div>
                    <strong style={{ flexShrink: 0, color: "var(--pine)" }}>
                      ₹{ord.totalAmount}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <main className="chat-shell">
          <div className="messages">
            {messages.length === 0 && (() => {
              const isVegOrJain = user.diet === "veg" || user.diet === "jain";
              const starterCards =
                user?.diet === "jain"
                  ? [
                      {
                        title: "Jain paneer tikka",
                        sub: "No onion, no garlic tandoor",
                        img: "/dishes/paneer-tikka.jpg",
                        prompt: "Jain paneer tikka",
                      },
                      {
                        title: "Paneer biryani",
                        sub: "Fragrant Jain rice bowls",
                        img: "/dishes/paneer-biryani.jpg",
                        prompt: "Paneer biryani",
                      },
                      {
                        title: "Mild & comforting",
                        sub: "Light Jain-friendly picks",
                        img: "/dishes/masala-dosa.jpg",
                        prompt: "Something mild and comforting",
                      },
                      {
                        title: "Something light & Jain",
                        sub: "Quick meals under ₹300",
                        img: "/dishes/mushroom-tikka.jpg",
                        prompt: "Something light and Jain under ₹300",
                      },
                    ]
                  : user?.diet === "eggetarian"
                  ? [
                      {
                        title: "Egg fried rice",
                        sub: "Wok-tossed bowls in 30 min",
                        img: "/dishes/egg-fried-rice.jpg",
                        prompt: "Egg fried rice",
                      },
                      {
                        title: "Egg seekh kebab",
                        sub: "Spiced grilled skewers",
                        img: "/dishes/egg-seekh-kebab.jpg",
                        prompt: "Egg seekh kebab",
                      },
                      {
                        title: "Spicy paneer tikka",
                        sub: "Tandoor & curries nearby",
                        img: "/dishes/paneer-tikka.jpg",
                        prompt: "Spicy paneer tikka under ₹300",
                      },
                      {
                        title: "What's my usual?",
                        sub: "Your verified repeat favourites",
                        img: "/dishes/paneer-biryani.jpg",
                        prompt: "What's my usual?",
                      },
                    ]
                  : user?.diet === "nonveg"
                  ? [
                      {
                        title: "Chicken fried rice",
                        sub: "Savory wok-tossed bowls",
                        img: "/dishes/egg-fried-rice.jpg",
                        prompt: "Chicken fried rice",
                      },
                      {
                        title: "Egg seekh kebab",
                        sub: "Smoky grilled starters",
                        img: "/dishes/egg-seekh-kebab.jpg",
                        prompt: "Egg seekh kebab",
                      },
                      {
                        title: "Paneer biryani",
                        sub: "Rich dum-cooked rice",
                        img: "/dishes/paneer-biryani.jpg",
                        prompt: "Paneer biryani",
                      },
                      {
                        title: "Something spicy under ₹300",
                        sub: "Bold non-veg & veg picks",
                        img: "/dishes/paneer-tikka.jpg",
                        prompt: "Something spicy under ₹300",
                      },
                    ]
                  : [
                      {
                        title: "Spicy veg under ₹300",
                        sub: "Tandoor & curries nearby",
                        img: "/dishes/paneer-tikka.jpg",
                        prompt: "Spicy veg under ₹300",
                      },
                      {
                        title: "Mushroom tikka",
                        sub: "Smoky charcoal skewers",
                        img: "/dishes/mushroom-tikka.jpg",
                        prompt: "Mushroom tikka",
                      },
                      {
                        title: "Quick masala dosa",
                        sub: "Crispy South Indian tiffins",
                        img: "/dishes/masala-dosa.jpg",
                        prompt: "Quick masala dosa",
                      },
                      {
                        title: "What's my usual?",
                        sub: "Your verified repeat favourites",
                        img: "/dishes/paneer-biryani.jpg",
                        prompt: "What's my usual?",
                      },
                    ];

              return (
                <div
                  style={{
                    width: "100%",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    textAlign: "center",
                    gap: 14,
                    paddingTop: 48,
                  }}
                >
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      padding: "5px 12px",
                      borderRadius: 999,
                      background: "var(--ok-soft)",
                      color: "var(--ok)",
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    <ShieldCheck size={14} />
                    Guardrails active for {user.city}
                  </span>
                  <h1
                    style={{
                      fontFamily: "var(--font-display)",
                      fontSize: 40,
                      fontWeight: 600,
                      color: "var(--pine)",
                      letterSpacing: "-0.02em",
                      lineHeight: 1.15,
                    }}
                  >
                    What are you craving today?
                  </h1>
                  <p className="muted" style={{ maxWidth: 480, fontSize: 14 }}>
                    Ask in English or Hinglish, tap a starter below, or use your
                    voice. Every dish is checked against your{" "}
                    {user.diet === "nonveg"
                      ? "Non-Veg"
                      : user.diet.charAt(0).toUpperCase() + user.diet.slice(1)}
                    {user.allergens.length > 0
                      ? ` and ${user.allergens.join(", ")}-free`
                      : ""}{" "}
                    locks.
                  </p>
                  <div
                    style={{
                      width: "100%",
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                      gap: 14,
                      marginTop: 12,
                    }}
                  >
                    {starterCards.map((card) => (
                      <button
                        key={card.title}
                        type="button"
                        onClick={() => sendQuickPrompt(card.prompt)}
                        style={{
                          textAlign: "left",
                          background: "#FFFFFF",
                          border: "1px solid var(--border)",
                          borderRadius: 16,
                          padding: 12,
                          display: "flex",
                          flexDirection: "column",
                          gap: 10,
                          cursor: "pointer",
                        }}
                      >
                        <img
                          src={card.img}
                          alt={card.title}
                          style={{
                            width: "100%",
                            height: 128,
                            objectFit: "cover",
                            borderRadius: 10,
                          }}
                        />
                        <div style={{ display: "grid", gap: 2 }}>
                          <span
                            style={{
                              fontSize: 14,
                              fontWeight: 700,
                              color: "var(--pine)",
                            }}
                          >
                            {card.title}
                          </span>
                          <span className="muted" style={{ fontSize: 12 }}>
                            {card.sub}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            {messages.map((m, mIdx) => {
              const rawDishes =
                m.role === "assistant"
                  ? Array.from(
                      new Map(
                        extractDishCards(
                          m.toolInvocations as Array<{
                            toolName: string;
                            state: string;
                            result?: unknown;
                          }>
                        ).map((d) => [d.id, d])
                      ).values()
                    )
                  : [];

              const isDiscoverySearch =
                m.role === "assistant" &&
                Array.isArray(m.toolInvocations) &&
                m.toolInvocations.some(
                  (ti) =>
                    ti.toolName === "search_dishes" &&
                    (!ti.args?.query || String(ti.args.query).trim() === "")
                );

              const discoveryPills = isDiscoverySearch
                ? Array.from(
                    new Set(
                      rawDishes.map((d) =>
                        d.name.replace(/\s*\([^)]*\)\s*/g, "").trim()
                      )
                    )
                  ).slice(0, 5)
                : [];

              const dishCards = isDiscoverySearch ? [] : rawDishes;
              const asksTastePref =
                m.role === "assistant" &&
                dishCards.length === 0 &&
                discoveryPills.length === 0 &&
                /spicy/i.test(m.content || "") &&
                /sweet/i.test(m.content || "") &&
                /mild/i.test(m.content || "");
              const tastePills = asksTastePref
                ? ["Spicy", "Mild & comforting", "Sweet"]
                : [];
              const asksConfirm =
                m.role === "assistant" &&
                dishCards.length === 0 &&
                discoveryPills.length === 0 &&
                tastePills.length === 0 &&
                /\b(confirm|are you looking for|would you like me to|shall i)\b/i.test(m.content || "") &&
                /\?\s*$/.test((m.content || "").trim());
              const confirmPills = asksConfirm ? ["Yes", "No"] : [];

              const isBlockedReply =
                m.role === "assistant" &&
                /isn['’]t allowed|not allowed|blocked/i.test(m.content || "");
              const displayContent =
                m.role === "assistant"
                  ? stripMarkdownTables(m.content || "")
                  : m.content;

              return (
                <div
                  key={m.id}
                  className={`msg ${m.role === "user" ? "user" : "assistant"}`}
                >
                  {isBlockedReply && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "8px 12px",
                        marginBottom: 8,
                        borderRadius: 10,
                        background: "var(--crimson-tint)",
                        border: "1px solid rgba(217, 56, 72, 0.2)",
                        color: "#991B1B",
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    >
                      <ShieldAlert size={14} style={{ color: "var(--crimson)", flexShrink: 0 }} />
                      <span>Blocked by your dietary / allergen guardrails</span>
                    </div>
                  )}

                  {displayContent ? (
                    <div>{renderFormattedText(displayContent)}</div>
                  ) : m.role === "assistant" &&
                    m.toolInvocations &&
                    m.toolInvocations.length > 0 ? (
                    <div className="muted">
                      Updated via{" "}
                      {m.toolInvocations.map((t) => t.toolName).join(", ")}.
                      Open your Bag to review items.
                    </div>
                  ) : null}

                  {m.role === "user" && !isLoading && (
                    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 4 }}>
                      <button
                        type="button"
                        onClick={() => {
                          stopSpeaking();
                          setMessages(messages.slice(0, mIdx));
                        }}
                        title="Undo"
                        aria-label="Undo"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          justifyContent: "center",
                          background: "transparent",
                          border: "none",
                          color: "rgba(243, 239, 230, 0.78)",
                          cursor: "pointer",
                          padding: 2,
                        }}
                      >
                        <RotateCcw size={13} strokeWidth={2.2} />
                      </button>
                    </div>
                  )}

                  {/* 1-tap clickable pills when Genie offers bulleted choices */}
                  {m.role === "assistant" &&
                    dishCards.length === 0 &&
                    (() => {
                      const choices =
                        tastePills.length > 0
                          ? tastePills
                          : discoveryPills.length > 0
                          ? discoveryPills
                          : confirmPills.length > 0
                          ? confirmPills
                          : extractSuggestedChoices(m.content || "");
                      if (choices.length < 2) return null;
                      return (
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 8,
                            marginTop: 12,
                          }}
                        >
                          {choices.map((choice) => (
                            <button
                              key={choice}
                              type="button"
                              className="pill-btn"
                              onClick={() => sendQuickPrompt(choice)}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 5,
                                fontWeight: 600,
                              }}
                            >
                              <span>{choice}</span>
                              <ArrowRight size={12} />
                            </button>
                          ))}
                        </div>
                      );
                    })()}

                  {/* Clickable dish cards with 1-tap + Add */}
                  {dishCards.length > 0 && (
                    <div className="dish-grid">
                      {dishCards.map((d) => {
                        const blocked = d.safeForUser === false;
                        const thumb = getDishImage(d.name);
                        const isEgg = d.name.toLowerCase().includes("egg");
                        const fssaiColor = blocked
                          ? "var(--crimson)"
                          : isEgg
                          ? "var(--amber)"
                          : "var(--ok)";
                        return (
                          <div
                            key={d.id}
                            className="dish-card"
                            style={{
                              opacity: blocked ? 0.6 : 1,
                              background: "#FFFFFF",
                            }}
                          >
                            <div style={{ display: "flex", gap: 10, alignItems: "center", minWidth: 0 }}>
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={d.name}
                                  style={{
                                    width: 56,
                                    height: 56,
                                    borderRadius: 10,
                                    objectFit: "cover",
                                    flexShrink: 0,
                                  }}
                                />
                              ) : (
                                <div
                                  aria-hidden="true"
                                  style={{
                                    width: 56,
                                    height: 56,
                                    borderRadius: 10,
                                    background: "var(--cream-card)",
                                    border: "1px solid var(--border)",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    color: "var(--muted)",
                                    flexShrink: 0,
                                  }}
                                >
                                  <Utensils size={20} />
                                </div>
                              )}
                              <div style={{ minWidth: 0, flex: 1, overflow: "hidden", display: "grid", gap: 3 }}>
                                <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
                                  <span
                                    title={isEgg ? "Eggetarian" : "Vegetarian"}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      width: 13,
                                      height: 13,
                                      marginTop: 3,
                                      border: `1px solid ${fssaiColor}`,
                                      borderRadius: 3,
                                      flexShrink: 0,
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: 5,
                                        height: 5,
                                        borderRadius: 999,
                                        background: fssaiColor,
                                      }}
                                    />
                                  </span>
                                  <span className="dish-name" style={{ lineHeight: 1.25 }}>
                                    {d.name}
                                  </span>
                                </div>
                                <div
                                  className="dish-meta"
                                  style={{
                                    display: "flex",
                                    flexWrap: "wrap",
                                    alignItems: "center",
                                    gap: "3px 8px",
                                  }}
                                >
                                  {d.restaurant && (
                                    <span title="Restaurant" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                                      <Store size={11} style={{ flexShrink: 0 }} />
                                      {d.restaurant}
                                    </span>
                                  )}
                                  <span title="Estimated delivery time" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                                    <Clock size={11} style={{ flexShrink: 0 }} />
                                    {d.etaMin ?? d.etaMinutes ?? "—"} min
                                  </span>
                                  {(d.spice || d.spiceLevel) ? (
                                    <span title="Spice level (out of 5)" style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
                                      <Flame size={11} style={{ color: "var(--crimson)", flexShrink: 0 }} />
                                      {d.spice ?? d.spiceLevel}/5
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                            <div className="dish-card-bottom">
                              <strong>₹{d.price}</strong>
                              {blocked ? (
                                <span
                                  style={{
                                    fontSize: 11,
                                    color: "var(--crimson)",
                                    fontWeight: 600,
                                  }}
                                >
                                  Blocked
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="add-btn"
                                  onClick={() => handleDirectAddToCart(d.id)}
                                >
                                  <Plus size={12} /> Add
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {m.toolInvocations && m.toolInvocations.length > 0 && (
                    <details className="tool-drawer">
                      <summary>
                        MCP Trace · {m.toolInvocations.length} call
                        {m.toolInvocations.length === 1 ? "" : "s"} (
                        {m.toolInvocations.map((t) => t.toolName).join(" → ")})
                      </summary>
                      <div className="tool-list">
                        {m.toolInvocations.map((ti) => (
                          <div key={ti.toolCallId}>
                            <strong>{ti.toolName}</strong>(
                            {JSON.stringify(ti.args)}) → {ti.state}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}

                  {m.role === "assistant" && m.content && (
                    <div className="msg-footer">
                      {m.toolInvocations && m.toolInvocations.length > 0 ? (
                        <span className="muted" style={{ fontSize: 11 }}>
                          <CheckCircle2
                            size={11}
                            style={{
                              display: "inline",
                              marginRight: 4,
                              color: "var(--ok)",
                            }}
                          />
                          Checked against profile
                        </span>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        className="icon-btn"
                        title="Read reply aloud"
                        onClick={() => speakText(m.content)}
                      >
                        <Volume2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {isLoading && (
              <div className="thinking">
                <Loader size={15} className="thinking-spinner" />
                <span>Genie is thinking...</span>
              </div>
            )}

            {error && (
              <div
                className="card"
                style={{
                  maxWidth: 520,
                  background: "var(--amber-soft)",
                  borderColor: "rgba(194,106,19,0.35)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                }}
              >
                <div style={{ fontSize: 13, color: "var(--amber)" }}>
                  <strong>Busy for a moment (Groq rate limit)</strong> —{" "}
                  {retryCountdown > 0
                    ? `refills in ${retryCountdown}s.`
                    : "ready to retry!"}
                </div>
                <button
                  type="button"
                  className="btn-outline"
                  disabled={retryCountdown > 0}
                  onClick={() => reload()}
                >
                  {retryCountdown > 0 ? `Retry (${retryCountdown}s)` : "Retry"}
                </button>
              </div>
            )}

            {micError && (
              <div className="muted" style={{ color: "var(--crimson)" }}>
                {micError}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Docked composer with quick pills + voice */}
          <div className="composer-dock">
            <div className="composer-inner">
              <div className="pill-bar">
                {messages.length > 0 && (
                  <button
                    type="button"
                    className="pill-btn"
                    onClick={() => {
                      setMessages([]);
                      stopSpeaking();
                    }}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      borderColor: "var(--pine)",
                      color: "var(--pine)",
                      fontWeight: 600,
                    }}
                  >
                    <SquarePen size={12} /> New chat
                  </button>
                )}
                {dynamicPills.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="pill-btn"
                    onClick={() => sendQuickPrompt(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              <form className="composer" onSubmit={handleSubmit}>
                <button
                  type="button"
                  className={`icon-btn ${isRecording ? "recording" : ""}`}
                  title={isRecording ? "Stop recording" : "Speak to order"}
                  onClick={toggleMicRecording}
                >
                  {isRecording ? <Square size={13} /> : <Mic size={15} />}
                </button>

                <button
                  type="button"
                  className={`icon-btn ${voiceMode ? "active" : ""}`}
                  title={
                    voiceMode
                      ? "Auto-speak ON (click to mute)"
                      : "Auto-speak OFF"
                  }
                  onClick={() => {
                    if (voiceMode) stopSpeaking();
                    setVoiceMode((v) => !v);
                  }}
                >
                  {voiceMode ? <Volume2 size={15} /> : <VolumeX size={15} />}
                </button>

                <input
                  value={input}
                  onChange={handleInputChange}
                  placeholder={
                    isRecording
                      ? "Recording… tap stop to transcribe"
                      : "Ask Genie to find, customize, or track food..."
                  }
                  disabled={isLoading}
                />

                <button
                  className="btn-primary"
                  style={{
                    width: 36,
                    height: 36,
                    padding: 0,
                    borderRadius: 999,
                    background: "var(--crimson)",
                    color: "#FFFFFF",
                    opacity: isLoading || !input.trim() ? 0.4 : 1,
                    flexShrink: 0,
                  }}
                  type="submit"
                  aria-label="Send message"
                  disabled={isLoading || !input.trim()}
                >
                  <ArrowUp size={16} />
                </button>
              </form>
            </div>
          </div>
        </main>
      )}

      {/* Slide-over Bag Drawer */}
      {bagOpen && (
        <div
          className="drawer-backdrop"
          onClick={() => setBagOpen(false)}
        >
          <aside className="drawer" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <h3 style={{ fontSize: 18, fontWeight: 800 }}>Your Bag</h3>
              <button
                className="icon-btn"
                onClick={() => setBagOpen(false)}
                title="Close bag"
              >
                <X size={16} />
              </button>
            </div>

            {!cart || cart.items.length === 0 ? (
              <div className="muted">Your bag is empty.</div>
            ) : (
              <>
                <div style={{ display: "grid", gap: 10 }}>
                  {cart.items.map((item) => (
                    <div
                      key={item.dishId}
                      className="card"
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 13,
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700 }}>
                          {item.name}
                        </div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {item.restaurantName}
                        </div>
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 8,
                            marginTop: 8,
                            padding: "2px 6px",
                            borderRadius: 999,
                            border: "1px solid var(--border)",
                            background: "var(--cream-card)",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => handleUpdateCartQty(item.dishId, -1)}
                            aria-label={`Decrease quantity of ${item.name}`}
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 999,
                              border: "none",
                              background: "transparent",
                              color: "var(--pine)",
                              fontWeight: 700,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            −
                          </button>
                          <span style={{ fontWeight: 700, minWidth: 16, textAlign: "center", fontVariantNumeric: "tabular-nums" }}>
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleUpdateCartQty(item.dishId, 1)}
                            aria-label={`Increase quantity of ${item.name}`}
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 999,
                              border: "none",
                              background: "transparent",
                              color: "var(--pine)",
                              fontWeight: 700,
                              cursor: "pointer",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <strong>₹{item.lineTotal}</strong>
                    </div>
                  ))}
                </div>

                {cart.requiresHighValueConfirm && (
                  <div
                    className="card"
                    style={{
                      background: "var(--amber-soft)",
                      borderColor: "rgba(194,106,19,0.35)",
                      fontSize: 12,
                      color: "var(--amber)",
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                    }}
                  >
                    <AlertTriangle size={15} />
                    <span>
                      High-value order (&gt; ₹2,000): explicit confirmation
                      required before ordering.
                    </span>
                  </div>
                )}

                <div className="card" style={{ display: "grid", gap: 6 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 16,
                      fontWeight: 800,
                    }}
                  >
                    <span>Total</span>
                    <span>₹{cart.totalAmount}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Estimated ETA: {cart.estimatedEtaMinutes} min
                  </div>
                </div>

                <div style={{ display: "grid", gap: 8 }}>
                  <button
                    className="btn-primary"
                    onClick={handleCheckoutCart}
                  >
                    Confirm & Place Order (₹{cart.totalAmount})
                  </button>
                  <button
                    type="button"
                    className="btn-outline"
                    style={{ justifyContent: "center" }}
                    onClick={handleClearCart}
                  >
                    Clear Bag
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
