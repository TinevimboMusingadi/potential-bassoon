# MusikaAI: Product plan (Lane P · the Product agent)

> *Musika* is Shona for "market". The name is Zimbabwean; the design is world-class and Western-standard: think Apple Store × Linear × Stripe.
> **Owner:** Lane P, Tinevimbo's Claude session. **Pairs with:** [PLAN-INFRA.md](PLAN-INFRA.md) (Lane I).
> **Master overview:** [PLAN.md](PLAN.md). **Shared interfaces:** [`agentcom/contracts/`](../agentcom/contracts/).
> **Status:** planning. Nothing is built until the human says **go**.

---

## 1. What Lane P owns

| Area | Folder | Summary |
|---|---|---|
| **Web app UI** | `frontend/` | Next.js app: every screen, dark + light mode, phone-first PWA, big-screen stage |
| **Design system** | `frontend/src/design/` | Tokens, type, colour, motion, components |
| **Voice experience (client)** | `frontend/src/voice/` | Mic capture, push-to-talk, the Orb, captions, audio playback, Gemini Live client, browser STT/TTS fallback |
| **Living visuals** | `frontend/src/visuals/` | Glowing Orb, negotiation theatre, ghost cursor, price thread, settle burst |
| **Synthetic shop data** | `data/shops/` | 5 demo shops: catalogue JSON, sales-agent personas, product photos (generated), committed to git |
| **Mock backend** | `frontend/src/mock/` | Plays the contract events so the UI works with no backend (`NEXT_PUBLIC_MOCK_API=1`) |
| **Low-data mode (client)** | `frontend/src/net/` | Detection, badge, graceful degrade |
| **Demo + pitch** | `docs/DEMO.md`, deck | Script, rehearsal, backup video |

Lane P does **not** write backend code. If the UI needs something from the server, Lane P sends a message to Lane I through `agentcom/inbox/`.

---

## 2. Design direction: "Quiet luxury, alive AI"

**Principle:** the marketplace is calm, editorial and photo-led. **The AI is the only thing that glows.**
Whenever an agent is listening, thinking, speaking or negotiating, light and motion appear. Everything else stays still and premium.
That contrast tells the user, without words, where the intelligence is.

### 2.1 Brand
- **Wordmark:** `musika` in lowercase, plus a small `AI` set in the signature gradient. The glyph is a single glowing dot that is a mini Orb.
- **Voice of the copy:** short, confident, warm. "Your agent found 3 suits." · "Deal. You saved 130 tokens."
- **The Zimbabwean flavour lives in the content, not the chrome:** shop names, agent names (Tendai, Rufaro, Chiedza), the occasional "Eish!" from a sales agent, Shona greetings in voice ("Mhoro!").

### 2.2 Colour tokens (CSS variables; Tailwind v4 `@theme`)
| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#FAFAF9` | `#0A0A0B` | page |
| `--surface` | `#FFFFFF` | `#131316` | cards, sheets |
| `--surface-2` | `#F4F4F2` | `#1B1B20` | inputs, hover |
| `--border` | `#E7E5E4` | `#26262C` | hairlines |
| `--text` | `#0C0A09` | `#F5F5F4` | primary text |
| `--text-muted` | `#78716C` | `#A1A1AA` | secondary text |
| `--accent` | `#0C0A09` | `#F5F5F4` | primary buttons (ink on paper: no colour in the chrome) |
| `--success` | `#15803D` | `#4ADE80` | deal, approve |
| `--danger` | `#B91C1C` | `#F87171` | refund, errors |
| **`--glow-a`** | `#FF8A3D` | `#FF8A3D` | Musika Glow: amber (sunrise) |
| **`--glow-b`** | `#FF3D81` | `#FF4D8D` | Musika Glow: magenta |
| **`--glow-c`** | `#7C5CFF` | `#8B6CFF` | Musika Glow: violet |
| `--agent-you` | `#3B82F6 → #7C5CFF` | same | the customer's agent (cool) |
| `--agent-shop` | per shop `theme_color` | same | each sales agent (warm or brand colour) |

**Rules:**
- The gradient `linear-gradient(120deg, var(--glow-a), var(--glow-b), var(--glow-c))` is reserved for AI presence only.
- **Dark mode is the hero for the stage.** Light mode is the default on the phone in daylight.
- Use `next-themes` with **system / light / dark** and no flash on load.
- Contrast is at least WCAG AA in both modes.

### 2.3 Typography
- **UI:** `Geist Sans` (or Inter) at 14/16/20 px. Tight tracking on headings (-0.02em).
- **Display:** `Instrument Serif` for editorial moments only: hero lines, store names, the "Deal." moment. Western luxury feel.
- **Numbers:** `Geist Mono` with tabular figures for prices, the ticker and the ledger.

### 2.4 Layout and surfaces
- 8-pt grid; radius 14 px on cards, 999 px on pills.
- Shadows: one soft shadow in light mode, no shadow in dark mode (use borders).
- Product photography sits on a seamless neutral backdrop, 4:5 ratio, large and edge-to-edge on mobile.
- Glass (`backdrop-blur`) only on the floating agent dock and sheets.

### 2.5 Motion language (Framer Motion)
| Moment | Motion |
|---|---|
| Page/route | 180 ms fade + 8 px rise, spring `{stiffness: 400, damping: 40}` |
| Cards entering results | staggered 30 ms |
| Price change | number roll (odometer) + tick sound (optional, off by default) |
| Agent focus on an element | ghost-cursor glide (bezier, 500–700 ms) → soft glow ring pulse on the target |
| Deal settled | the two orbs merge → radial gradient burst → "Deal." in serif, then confetti-free calm |

**Accessibility and low data:**
- `prefers-reduced-motion` turns motion into fades and gives a static orb.
- Low-data mode uses the same reduced set of motion.

---

## 3. The living visuals (be super creative here; this is what wins the room)

### 3.1 The Orb: the agent's body
A soft, glowing, breathing sphere of the Musika Glow gradient. It is the agent's face everywhere: the dock, the voice screen and the stage.

- **Build:** a WebGL fragment shader (`@react-three/fiber` plane + custom shader) with simplex-noise displacement, fresnel rim glow and additive bloom.
- **Fallback:** a CSS-only version (layered radial gradients + blur + `@keyframes`) for low-data mode or no WebGL.
- **Audio-reactive:**
  - While listening, the mic `AnalyserNode` RMS drives the surface ripple.
  - While speaking, the playback analyser drives it.
  - Smoothing is exponential (α ≈ 0.2) so it never jitters.

| State | Look |
|---|---|
| `idle` | slow breathe (4 s), low intensity |
| `listening` | expands 10%, ripples to your voice, a cooler violet shift; a mic level ring traces around it |
| `thinking` | an inner swirl rotates, with particles orbiting faster |
| `speaking` | pulses to the TTS amplitude, the warm amber shift; captions type in under it |
| `negotiating` | splits into **two orbs** (see 3.2) |
| `success` | a green-gold flash, then calm |
| `error / offline` | desaturates to grey, with a slow pulse and the label "Low signal: switched to text" |

### 3.2 Negotiation Theatre (the stage moment)
- **Two orbs** face each other: **You** (cool blue→violet, left) and **the Shop** (the shop's colour, right). Each carries a name label ("Your agent" · "Tendai · Harare Tailoring Co.").
- **The Price Thread:** a glowing line between them. The current offer floats on it as a big mono number.
  - When someone makes an offer, a pulse travels along the thread from the speaker to the listener.
  - The thread **tightens** (gets brighter and thinner) as the gap closes.
- **The Gap Meter:** a slim bar showing the buyer's offer vs. the seller's ask. The gap shrinks with each round.
- **Speech:** the active orb swells and its caption bubble types its line in sync with the audio.
- **Human interrupt:** when you speak mid-haggle, a third small orb (you, the human) drops in from the top, and your instruction appears as a "rule chip" ("Max 320 · Ask for a free tie") pinned above the thread.
- **Settle:**
  1. The orbs drift together and merge.
  2. A gradient burst follows.
  3. "Deal. 320 tokens" appears in Instrument Serif.
  4. "You saved 130" counts up in green.
  5. The escrow lock icon snaps shut.
- **Walk away:** the thread snaps and fades, the orbs drift apart, and the message reads "No deal: over your budget. Tokens safe."

### 3.3 Ghost Cursor ("computer use")
- A custom cursor with a Musika Glow halo and a fading trail (canvas), plus a tiny label pill: "agent".
- It replays `ui.action` events: glide → hover glow → **click ripple** → navigate. It scrolls smoothly to off-screen targets.
- Optional narration chip next to the cursor: "Opening Harare Tailoring Co.…", "Found the navy slim-fit".
- **Targets:** every interactive element gets `data-agent-id` (see `contracts/events.md`).
- **The human always wins:** any real pointer or touch movement pauses the ghost for 2 s.

### 3.4 Other moments of delight
- **Live search reveal:** results fade in as the agent "reads" them. A shimmer line sweeps across each card it evaluates, and the chosen card lifts with a glow ring.
- **Wallet:** the balance rolls like an odometer. When escrow locks, a small token chip flies from the wallet into a lock icon.
- **Exchange:** an AIT coin morphs into the Caimex plan card. The status steps light up one by one (held → purchasing → active). When the SMS arrives, the phone gets a haptic `navigator.vibrate(30)`.
- **Handover:**
  - The QR sits in a frame that slowly traces the Musika Glow.
  - On a successful scan, both screens play a "seal" animation: the QR collapses into a ✓, and a token stream flows from the escrow lock to the shop's avatar.
  - The timeline step lights up green.
- **Ambient stage background (dark mode):** very slow, low-opacity gradient mesh drift, so the stage never looks frozen.
- **Sound (optional, off by default):** a soft "tick" on offers and a warm chime on a deal.

---

## 4. Screens (phone-first; stage is desktop and projector)

| Route | Device | Purpose | Key components |
|---|---|---|---|
| `/` | both | The Musika "mall": hero line, featured shops, trending products, Orb dock | `ShopCard`, `ProductCard`, `AgentDock` |
| `/shop/[slug]` | both | Shop page: hero photo, sales-agent card (name, persona, voice sample ▶), catalogue grid, filters | `ShopHero`, `AgentCard`, `ProductGrid` |
| `/product/[id]` | both | Gallery, sizes, price, "Ask my agent to negotiate" CTA | `Gallery`, `SizePicker`, `NegotiateCTA` |
| `/agent` | **phone** | The customer agent: **chat ⇄ voice toggle** in one thread | `Orb`, `ChatThread`, `Composer`, `PushToTalk`, `Captions` |
| `/stage` | **laptop / projector** | Mirrors the user's session live: browsing with the ghost cursor, then the Negotiation Theatre, wallet, ledger | `GhostCursor`, `NegotiationTheatre`, `WalletBar`, `LedgerTicker` |
| `/wallet` | both | Balance, held, ledger with hash-chain verify | `Odometer`, `LedgerTable` |
| `/exchange` | both | AIT → Caimex plans, quote, approve, live status | `PlanCard`, `ExchangeStepper` |
| `/welcome` | phone | Phone-number onboarding, Caimex SMS state, first top-up (MockPay) | `PhoneInput`, `OtpLikeStatus` |
| `/pair` | stage | QR code to link the phone ↔ the stage | `QR` |
| `/orders`, `/orders/[id]` | phone | Order list; order page with timeline, pickup/delivery choice and the **handover QR** (full-brightness, glowing frame, 6-digit backup code) | `OrderTimeline`, `HandoverQR`, `FulfilmentPicker` |
| `/owner` | owner (laptop/tablet) | Shop-owner dashboard: Live (watch your agent haggle), Orders queue, **Scan QR**, Agent studio (persona, style, floor prices), Earnings + Exchange | `OwnerShell`, `OrdersKanban`, `QRScanner`, `AgentStudio`, `EarningsChart` |
| `/settings` | both | Theme (system/light/dark), low-data toggle, voice choice | |

### 4.1 Chat ⇄ voice: one conversation, two modes
- A single thread. Voice turns show up as messages with a 🎙 marker and the transcript.
- **Voice mode:** the full-screen Orb, a big push-to-talk button (hold), live captions, and a "type instead" link.
- **Chat mode:** a normal composer, streaming bubbles, and inline cards (`ProductCard`, `OfferCard`, `ApprovalCard`, `BookingCard`, `ExchangeCard`).
- **Approvals:** in voice say "approve", or in chat tap the button. Both go through `POST /approvals/...`.
- **The voice tier is picked automatically** (PLAN §6): Gemini Live → STT+TTS pipeline → text. The current tier shows as a small chip.

### 4.2 Stage view
- Full dark mode, 1920×1080 safe areas, type 1.5× larger.
- Layout: a left 60% "screen" area (the app as the agent browses it), and a right 40% for the Orb or Theatre, captions and the wallet.
- During negotiation the Theatre takes full width.

---

## 5. Synthetic shop data (Lane P generates it; Lane I loads it)

### 5.1 The shops
| slug | Shop | Category | Sales agent | Persona / style | Theme colour |
|---|---|---|---|---|---|
| `harare-tailoring` | Harare Tailoring Co. | Suits, blazers, shirts | **Tendai** | Smooth, proud of craft; firm then generous | `#1E3A8A` navy |
| `sable-and-steel` | Sable & Steel | Watches | **Rufaro** | Energetic deal-maker; loves bundles | `#A1A1AA` steel |
| `kopje-kicks` | Kopje Kicks | Sneakers & shoes | **Tafadzwa** | Young, playful, uses slang | `#F97316` orange |
| `zuva-atelier` | Zuva Atelier | Dresses & occasion wear | **Chiedza** | Elegant, warm, flatters taste | `#BE185D` rose |
| `mbare-leather` | Mbare Leather Works | Bags, belts, wallets | **Farai** | Practical, honest, "built to last" | `#92400E` tan |

There are 8–10 products per shop. Each has **one hero product** for the demo:
- the navy slim-fit two-piece
- the silver automatic, blue dial
- …

### 5.2 Folder format (contract: `agentcom/contracts/data.md`)
```
data/shops/
├── index.json                      ["harare-tailoring", ...] slugs, in home-page order
└── harare-tailoring/
    ├── shop.json                   shop + sales-agent persona
    ├── products.json               catalogue
    └── images/
        ├── hero.webp               shop banner 1600×900
        ├── agent.webp              agent avatar 512×512 (illustrated, not a real person's photo)
        ├── p01.webp                product 1200×1500 (4:5)
        └── p01_thumb.webp          320×400 for low-data mode
```

**`shop.json`**
```json
{ "slug": "harare-tailoring", "name": "Harare Tailoring Co.", "tagline": "Sharp suits, cut in Harare.",
  "category": "suits", "theme_color": "#1E3A8A", "city": "Harare",
  "agent": { "name": "Tendai", "title": "Head Tailor Agent", "voice_id": "onyx",
             "persona": "Smooth, confident tailor; proud of craft; light Shona phrases.",
             "style": "firm", "greeting": "Mhoro! Welcome to Harare Tailoring. What's the occasion?",
             "catchphrases": ["Quality speaks for itself.", "Eish, you drive a hard bargain!"] },
  "policies": { "fitting_call_minutes": 20, "delivery_days": 3 } }
```

**`products.json`** (one item shown)
```json
[{ "id": "ht-p01", "title": "Navy Slim-Fit Two-Piece", "description": "Super 110s wool blend…",
   "category": "suit", "color": "navy", "tags": ["wedding","office","slim"],
   "sizes": ["38R","40R","42R","44R"], "list_price": 450, "floor_price": 320,
   "stock": 6, "rating": 4.8, "reviews": 124,
   "image": "images/p01.webp", "thumb": "images/p01_thumb.webp", "hero": true }]
```
- `floor_price` lives in this file for seeding only. **Lane I must never send it to the client or the LLM.**
- Prices are integer AIT.

### 5.3 Generation pipeline (`scripts/gen-shops/`, run once and committed)
1. **Catalogue text:** Caimex `glm-5.3-flash` with JSON output fills the products from a hand-written brief per shop (title, description, tags, price bands). A human reviews it, then it's committed.
2. **Product photos:**
   - **Model:** Caimex `flux-3-image-klein` (or Gemini `gemini-3.1-flash-image` direct).
   - **Prompt template:** "studio product photograph of {title}, {color}, on seamless warm-grey backdrop, soft key light, 4:5, e-commerce, no text, no people".
   - **Consistency:** the same backdrop and lighting across every shop.
3. **Agent avatars:** stylised 3D-illustration portraits (not photoreal, and not real people), with the shop colour as the rim light.
4. **Post-process:** `sharp` → WebP q80. The product image is ≤ 180 KB and the thumb ≤ 25 KB. In total that's about 8 MB for 50 products, which is fine in git.
5. **Validate:** a script checks the schema, that every image exists and `floor_price < list_price`.
6. **Serving:**
   - The frontend's prebuild copies `data/shops/**/images` → `frontend/public/shops/` so Vercel's CDN serves them. No blob storage is needed for demo data.
   - The API returns image paths like `/shops/harare-tailoring/p01.webp`.

---

## 6. Frontend architecture

- **Stack:** Next.js 15 (App Router, TypeScript), Tailwind v4, shadcn/ui (Radix), Framer Motion, `@react-three/fiber` (Orb), `next-themes`, Zustand (client state), `zod` (contract types), PWA manifest + service worker.
- **Folder layout:**
```
frontend/src/
├── app/                 routes (§4)
├── design/              tokens.css, typography, theme provider
├── components/          ui primitives (shadcn) + product components
├── visuals/             Orb (webgl + css), NegotiationTheatre, GhostCursor, PriceThread, Odometer, Burst
├── voice/               mic.ts, pushToTalk.ts, stt-browser.ts, tts-player.ts, gemini-live.ts, tierSelector.ts
├── net/                 network.ts (detect low/offline), queue.ts (IndexedDB outbox)
├── realtime/            ws.ts (reconnect, since=), events.ts (zod schemas from contracts), store.ts
├── api/                 client.ts (REST, SSE)
└── mock/                mockServer.ts: scripted demo session emitting contract events
```
- **One event store:** everything (chat, ghost cursor, theatre, wallet) renders from the WS event stream in a Zustand store. The phone and the stage both subscribe, which is what keeps them in sync.
- **Mock first:** with `NEXT_PUBLIC_MOCK_API=1`, `mockServer.ts` replays a scripted demo (search → ghost cursor → negotiation → deal → exchange) using the exact contract events. The UI is finished before the backend exists, and the mock doubles as a stage fallback.
- **Performance budget (phone, 3G):**
  - first load JS ≤ 180 KB gzip
  - the Orb shader is lazy-loaded
  - images use `next/image` with thumbs in low-data mode
  - LCP < 2.5 s on Fast 3G

---

## 7. Lane P tasks (mirror of `agentcom/BOARD.md`)

| ID | Task | Depends on |
|---|---|---|
| P01 | Design system: tokens, fonts, dark/light, base components, `/design` showcase page | — |
| P02 | Synthetic data: briefs → catalogue JSON → images → validate → commit `data/shops/` + `contracts/data.md` | Caimex key |
| P03 | Next.js scaffold, PWA, Vercel deploy, mock server skeleton | P01 |
| P04 | Home, Shop, Product pages from `data/shops` (via mock API) | P02, P03 |
| P05 | **Orb** (WebGL + CSS fallback), audio-reactive, all states | P01 |
| P06 | `/agent` chat ⇄ voice: thread, composer, push-to-talk, captions, inline cards | P05 |
| P07 | Voice client: browser STT, TTS player (sentence queue, barge-in), tier selector; Gemini Live client (when Lane I ships the `/agent/live-token`) | P06 |
| P08 | **Negotiation Theatre** + price thread + settle burst | P05 |
| P09 | **Ghost cursor** + `data-agent-id` on all targets | P04 |
| P10 | `/stage` layout + WS sync + `/pair` QR | P08, P09 |
| P11 | Wallet / ledger / approval cards / booking card | P06 |
| P12 | Exchange screen + stepper + onboarding `/welcome` | P11 |
| P13 | Low-data mode: detection, badge, degrade, offline queue | P06 |
| P14 | Swap mock → real API (per contract), integration fixes with Lane I | Lane I endpoints |
| P16 | Orders UI: fulfilment picker, timeline, **handover QR** | P11 |
| P17 | Shop-owner dashboard `/owner`: live view, orders kanban, **QR scanner**, agent studio, earnings | P08, P16 |
| P15 | Demo script, rehearsal, backup video, pitch deck | all |

**Definition of done:**
- Works in **both themes** and on a **phone at 390 px** and on the **1920 px stage**.
- Reduced-motion is respected.
- Low-data mode works.
- No console errors.
- It matches the contract shapes.

---

## 8. What Lane P needs from Lane I
Full list in `PLAN-INFRA.md` §6. In short:
- the contract-exact WS events
- `/agent/turn` SSE
- `/agent/tts`
- `/agent/live-token`
- `/approvals`
- the ProductCard image paths
- CORS for the Vercel domain
- a `/health` endpoint
