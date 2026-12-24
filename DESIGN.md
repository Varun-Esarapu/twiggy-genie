# Twiggy Genie — Design System (`DESIGN.md`)

Warm, editorial light-mode food-ordering UI paired with a Deep Pine hero and crisp technical accents for AI/MCP guardrails.

---

## 1. Color Tokens (`globals.css`)

Duplicate tokens (`Secondary` / `Surface Elevated` and `Outline` / `Pine Hairline`) are merged below.

| Token | CSS Variable | Hex | Usage |
| :--- | :--- | :--- | :--- |
| Deep Pine (Primary) | `--color-primary` | `#122B26` | Hero panel, primary dark pills/tabs, headings, wordmark |
| Canvas (Surface) | `--color-surface` | `#F3EFE6` | App background canvas |
| Cream (Elevated) | `--color-surface-elevated` | `#FAF8F4` | Cards, Auth container, floating dish pill |
| Pure White | `--color-surface-pure` | `#FFFFFF` | Inputs, unselected chips, nested controls |
| Pine Hairline | `--color-outline` | `#122B261F` | Card borders, input borders, subtle dividers |
| Chili Crimson | `--color-crimson` | `#D93848` | Primary CTA buttons (`Start Ordering`, `Confirm & Place Order`), validation errors |
| Crimson Tint | `--color-crimson-tint` | `#FEF2F2` | Blocked-dish states, error banners |
| Amber Warning | `--color-amber` | `#D97706` | Guardrail warnings, `₹2,000` re-confirmation alerts |
| Amber Tint | `--color-amber-tint` | `#FEF3C7` | Warning banners, amber callout pills |
| Emerald Teal | `--color-emerald` | `#0F766E` | Verified badges on **light** surfaces (Chat, Bag, Profile) |
| Emerald Tint | `--color-emerald-tint` | `#ECFDF5` | Verified badge backgrounds; trust-strip icons on the **dark** hero scrim |

---

## 2. Typography (`next/font/google`)

| Role | Font Family | Weight(s) | Usage |
| :--- | :--- | :--- | :--- |
| Display / Serif | `Fraunces` | `600` | Hero headlines, `twiggy.` wordmark, section & card titles |
| Body / UI | `Plus Jakarta Sans` | `400`, `500`, `600` | Body copy, chat messages, buttons, inputs, dish names, metadata |
| Mono | `IBM Plex Mono` | `500` | `genie` badge, MCP traces, confirmation IDs (e.g., `conf_9f2a1c`) |

---

## 3. Core Components

* **Buttons:**
  * Primary CTA: Chili Crimson (`#D93848`), white text, pill/rounded-full radius, `Plus Jakarta Sans` 600.
  * Disabled: Muted rose/opacity state.
* **Cards:** Cream (`#FAF8F4`) with `1px solid #122B261F` border and soft subtle elevation.
* **Chips / Pills:** White (`#FFFFFF`) with hairline border when unselected; Deep Pine (`#122B26`) with white text when active.
* **FSSAI Dietary Marks:** Standard square-border + dot/triangle icons matching Veg (green), Jain (green), Eggetarian, and Non-Veg.

---

## 4. Screen Layouts

### Auth / Onboarding (`src/app/page.tsx`)
* **Left Panel (Deep Pine Hero):**
  * Full-bleed food spread background image with a dark Deep Pine gradient scrim.
  * Top-left brand mark: `twiggy.` (serif) + `genie` (mono pill).
  * Serif headline (`Fraunces` 600): *"Order food safely from your favorite AI assistant."*
  * Subcopy: Plain English/Hinglish ordering across 6 Indian cities.
  * **Trust Strip (3 items):** Use light mint (`#ECFDF5`) icons for contrast on the dark background:
    1. Allergen & diet locks
    2. ₹2,000 re-confirmation
    3. Verified open kitchens
  * **Floating Auto-Rotating Dish Pill (above city list):**
    * Cream (`#FAF8F4`) pill with fixed height and min-width to prevent layout jitter.
    * Shows **ONLY**: `[circular dish thumbnail]` + `[matching FSSAI square-dot mark]` + `[Dish Name]`.
    * **No** restaurant name, star rating, or allergen tag.
    * Cycles every `4s` across 4–5 seeded dishes (Veg, Jain, Eggetarian, Non-Veg) with smooth CSS `opacity` + subtle `translateY` transition. Pauses on hover; respects `prefers-reduced-motion`.
  * **Bottom City Strip (static):** `Bengaluru · Mumbai · Delhi · Hyderabad · Chennai · Pune` with loosened dot spacing. Optionally highlight the city currently selected in the right-hand dropdown (full white) and dim the rest (`opacity: 0.55`).
* **Right Panel (Auth Card):**
  * Segmented tabs: `Quick Demo` | `Sign Up` | `Log In`.
  * Title: *"Set your dietary profile"* (`Fraunces` 600).
  * Form fields: `City` dropdown, `Default Budget (₹)` input, `Diet` pill selector (`Veg`, `Jain`, `Eggetarian`, `Non-Veg`) with dynamic helper text, `Allergens` chip/text input.
  * Sign Up password validation: `"Minimum 6 characters required."` shown in crimson (`#D93848`) when `< 6` chars (including empty), hidden once `>= 6` chars.
  * Full-width Chili Crimson CTA: `Start Ordering →`.

### Chat, Bag, Orders & Profile
* **Canvas & Cards:** Warm canvas (`#F3EFE6`) with elevated cream (`#FAF8F4`) cards and `#122B261F` borders.
* **Status Semantics:** Emerald (`#0F766E` / `#ECFDF5`) for verified kitchens & safe items; Amber (`#D97706` / `#FEF3C7`) for `₹2,000` re-confirmations & warnings; Crimson (`#D93848` / `#FEF2F2`) for blocked dishes & allergen violations.
* **Technical Details:** Display MCP tool traces, order IDs, and confirmation tokens in `IBM Plex Mono`.

---

## 5. Implementation Rules
* Keep all backend API routes, Drizzle schema, deterministic dietary/allergen guardrails, and `/mcp` server untouched during UI updates.
* Load all fonts via `next/font/google` in `src/app/layout.tsx`.
