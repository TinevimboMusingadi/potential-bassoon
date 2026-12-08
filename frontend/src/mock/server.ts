"use client";
/**
 * In-browser mock backend: a scripted, intent-driven demo session that emits contract-exact
 * events (agentcom/contracts/events.md) with natural timing. It stands in for the WS hub,
 * `/agent/turn`, `/approvals`, `/negotiations/{id}/human` and `/health` when
 * NEXT_PUBLIC_MOCK_API is on (the default), and doubles as the stage fallback.
 *
 * The stage demo (PLAN §14), typed or spoken:
 *   1. "I need a suit and a watch for a wedding, budget 900"
 *        → agent reply (streamed) → ui.action (shop → product) → search.results
 *        → negotiation with Tendai on the Navy Slim-Fit (ht-p01, list 450)
 *   2. mid-haggle: "Don't go above 320 and ask for a free tie"
 *        → negotiation.human → adapted moves → settled at 320 (+ free tie)
 *        → escrow.locked + wallet.updated → approval.requested
 *   3. "approve" (or tap) → order.updated(placed) → booking.created → wallet.updated
 *   4. "yes, get the watch" → Rufaro, Silver Automatic (ss-p01, list 600) → deal → approve
 *   5. "Exchange my savings for a Caimex plan" → exchange.status quoted → held → approve → completed
 * Pacing: each negotiation move waits for the client's `tts.done` (or a len×60 ms timeout).
 */
import type { ProductCard } from "@/api/types";
import type { ClientMessage, EventData, EventType, NetMode, RealtimeEvent } from "@/realtime/events";
import { loadMockCatalogue, type MockCatalogue, type MockShop } from "./catalogue";
import { HaggleEngine, parseHumanRule, r5 } from "./negotiation";

export const CUSTOMER_AGENT = { agent_id: "customer:musika", voice_id: "marin" } as const;
const STORAGE_KEY = "musika-mock-v1";
const START_BALANCE = 1000;

type Listener = (ev: RealtimeEvent) => void;
export type TurnRequest = { conversation_id?: string; text: string; mode: "chat" | "voice"; net: "normal" | "low" };
export type TurnHandlers = { onDelta?: (text: string) => void; onTool?: (name: string, args: unknown) => void };
type PendingApproval = { approve: () => Promise<void>; reject: () => Promise<void> };

type Ctx = {
  budget?: number;
  spent: number;
  saved: number;
  wantsWatch: boolean;
  suitDone: boolean;
  watchDone: boolean;
  offered: "watch" | null;
  size?: string;
  forWedding: boolean;
  /** product the agent last offered to negotiate */
  suggested?: string;
};

type Persisted = {
  log: RealtimeEvent[];
  nextId: number;
  wallet: { balance: number; held: number };
  ctx: Ctx;
  conv: string;
  seq: number;
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const rid = () => Math.random().toString(36).slice(2, 8);
const freshCtx = (): Ctx => ({ spent: 0, saved: 0, wantsWatch: false, suitDone: false, watchDone: false, offered: null, forWedding: false });

function parseBudget(t: string): number | undefined {
  const m =
    t.match(/budget\D{0,14}(\d{2,5})/i) ??
    t.match(/(\d{2,5})\s*(?:tokens|ait|all[- ]in)/i) ??
    t.match(/(?:under|below|up to|max(?:imum)?)\s*(\d{2,5})/i);
  return m ? parseInt(m[1], 10) : undefined;
}

/** Next weekday (Thu = 4) at hh:00 local time, as ISO. */
function nextWeekday(day: number, hour: number) {
  const d = new Date();
  d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7 || 7));
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

export class MockServer {
  readonly room = "user:u_demo";
  private log: RealtimeEvent[] = [];
  private nextId = 1;
  private seq = 0;
  private listeners = new Set<Listener>();
  private wallet = { balance: START_BALANCE, held: 0 };
  private ctx: Ctx = freshCtx();
  private conv = `c_${rid()}`;
  private netMode: NetMode = "normal";
  private devices = new Map<string, "phone" | "stage" | "laptop">();
  private chain: Promise<unknown> = Promise.resolve();
  private neg: { id: string; engine: HaggleEngine; shop: MockShop; product: ProductCard } | null = null;
  private pending = new Map<string, PendingApproval>();
  private ttsWaiters = new Map<string, () => void>();
  private turnReply: ((r: { message_id: string; conversation_id: string }) => void) | null = null;
  private turnHandlers: TurnHandlers | null = null;
  private fuel = { customer: 4.8, sales: {} as Record<string, number>, lastAt: 0 };
  private epoch = 0;
  catalogue: MockCatalogue | null = null;

  constructor() {
    this.restore();
  }

  // ---- transport ---------------------------------------------------------------------------
  subscribe(fn: Listener, since = 0): () => void {
    for (const ev of this.log) if (ev.id > since) fn(ev);
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  /** Client → server WS messages. */
  handle(msg: ClientMessage, deviceId = "phone-1") {
    switch (msg.type) {
      case "hello": {
        this.devices.set(deviceId, msg.device);
        this.emit("presence", { devices: [...this.devices].map(([id, label]) => ({ id, label })) });
        if (!this.log.some((e) => e.type === "wallet.updated")) this.emit("wallet.updated", { ...this.wallet });
        break;
      }
      case "tts.done": {
        const k = `${msg.negotiation_id}:${msg.seq}`;
        this.ttsWaiters.get(k)?.();
        this.ttsWaiters.delete(k);
        break;
      }
      case "net.mode":
        this.netMode = msg.mode;
        this.emit("net.mode", { mode: msg.mode, device: this.devices.get(deviceId) ?? "phone" });
        break;
      case "ping":
        break;
    }
  }

  private emit<T extends EventType>(type: T, data: EventData<T>) {
    const ev = { id: this.nextId++, type, room: this.room, ts: new Date().toISOString(), data } as RealtimeEvent;
    this.log.push(ev);
    if (this.log.length > 600) this.log = this.log.slice(-600);
    this.save();
    for (const fn of this.listeners) fn(ev);
    return ev;
  }

  // ---- persistence (reload keeps the conversation; in-flight scripts stop) -------------------
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private save() {
    if (typeof window === "undefined" || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const p: Persisted = { log: this.log, nextId: this.nextId, wallet: this.wallet, ctx: this.ctx, conv: this.conv, seq: this.seq };
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(p));
      } catch {
        /* quota: ignore */
      }
    }, 150);
  }
  private restore() {
    if (typeof window === "undefined") return;
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as Persisted;
      Object.assign(this, { log: p.log, nextId: p.nextId, wallet: p.wallet, ctx: { ...freshCtx(), ...p.ctx }, conv: p.conv, seq: p.seq });
      // A negotiation interrupted by a reload can't resume: close it honestly.
      const started = new Set<string>();
      for (const e of this.log) {
        if (e.type === "negotiation.started") started.add(e.data.negotiation_id);
        if (e.type === "negotiation.settled") started.delete(e.data.negotiation_id);
      }
      for (const id of started) this.emit("negotiation.settled", { negotiation_id: id, status: "walked" });
    } catch {
      /* corrupt: start fresh */
    }
  }

  reset() {
    this.epoch++;
    this.log = [];
    this.nextId = 1;
    this.seq = 0;
    this.wallet = { balance: START_BALANCE, held: 0 };
    this.ctx = freshCtx();
    this.conv = `c_${rid()}`;
    this.neg = null;
    this.pending.clear();
    for (const r of this.ttsWaiters.values()) r();
    this.ttsWaiters.clear();
    this.chain = Promise.resolve();
    if (typeof window !== "undefined") window.sessionStorage.removeItem(STORAGE_KEY);
  }

  // ---- REST stand-ins ------------------------------------------------------------------------
  /** POST /agent/turn (SSE). Resolves with the `done` payload once the first reply has streamed. */
  turn(req: TurnRequest, handlers: TurnHandlers = {}): Promise<{ message_id: string; conversation_id: string }> {
    const text = req.text.trim();
    this.emit("message.user", {
      conversation_id: this.conv,
      message_id: `mu_${++this.seq}`,
      text,
      mode: req.mode,
      device: "phone",
    });
    // Mid-haggle, anything but approve/reject is an instruction to the negotiation.
    if (this.neg && !/^\s*(approve|reject)\b/i.test(text)) {
      void this.human(this.neg.id, text);
      handlers.onTool?.("negotiation_instruct", { negotiation_id: this.neg.id, instruction: text });
      return Promise.resolve({ message_id: "", conversation_id: this.conv });
    }
    return new Promise((resolve) => {
      const epoch = this.epoch;
      this.chain = this.chain.then(async () => {
        if (epoch !== this.epoch) return resolve({ message_id: "", conversation_id: this.conv });
        this.turnHandlers = handlers;
        this.turnReply = resolve;
        try {
          await this.route(text);
        } catch (e) {
          console.error("[mock] turn failed", e);
        } finally {
          this.turnReply?.({ message_id: "", conversation_id: this.conv });
          this.turnReply = null;
          this.turnHandlers = null;
        }
      });
    });
  }

  /** POST /negotiations/{id}/human */
  async human(negotiationId: string, instruction: string) {
    if (!this.neg || this.neg.id !== negotiationId) return { ok: false };
    const rule = parseHumanRule(instruction);
    this.neg.engine.addRule(rule);
    this.emit("negotiation.human", {
      negotiation_id: negotiationId,
      instruction: rule.instruction,
      ...(rule.maxBudget ? { new_max_budget: rule.maxBudget } : {}),
    });
    return { ok: true };
  }

  /** POST /approvals/{kind}/{ref_id} */
  async decide(kind: "escrow" | "exchange", refId: string, decision: "approve" | "reject") {
    const p = this.pending.get(`${kind}:${refId}`);
    if (!p) return { ok: false };
    this.pending.delete(`${kind}:${refId}`);
    const epoch = this.epoch;
    this.chain = this.chain.then(() => (epoch === this.epoch ? (decision === "approve" ? p.approve() : p.reject()) : undefined));
    return { ok: true };
  }

  /** POST /negotiations */
  async startNegotiation(productId: string, maxBudget: number) {
    const cat = await this.cat();
    const product = cat.products.find((p) => p.id === productId);
    if (!product) throw new Error("not_found");
    const id = `neg_${rid()}`;
    void this.runNegotiation(product, maxBudget, {}, id);
    return { negotiation_id: id };
  }

  /** GET /health with a simulated round-trip (navigator.connection.rtt when available). */
  async health() {
    const conn = (navigator as Navigator & { connection?: { rtt?: number } }).connection;
    const forced = (window as Window & { __MUSIKA_FAKE_RTT__?: number }).__MUSIKA_FAKE_RTT__;
    const rtt = forced ?? Math.max(40, (conn?.rtt ?? 90) + Math.random() * 40);
    await sleep(rtt);
    if (!navigator.onLine) throw new Error("offline");
    return { ok: true, version: "mock", llm: "glm-5.3-flash", exchange_mode: "mock" as const };
  }

  // ---- script helpers ------------------------------------------------------------------------
  private async cat() {
    this.catalogue ??= await loadMockCatalogue();
    return this.catalogue;
  }

  private get low() {
    return this.netMode !== "normal";
  }

  /** Stream a customer-agent message as deltas, then `message.done`. */
  private async say(text: string, opts: { pauseAfter?: boolean } = {}) {
    const message_id = `ma_${++this.seq}`;
    const base = { conversation_id: this.conv, message_id, role: "customer_agent" as const, agent_id: CUSTOMER_AGENT.agent_id };
    await sleep(this.turnReply ? 450 : 250); // "thinking"
    const chunks = text.match(/\S+\s*/g) ?? [text];
    for (let i = 0; i < chunks.length; i += 2) {
      const delta = chunks.slice(i, i + 2).join("");
      this.emit("message.delta", { ...base, text_delta: delta });
      this.turnHandlers?.onDelta?.(delta);
      await sleep(this.low ? 10 : 38 + Math.random() * 30);
    }
    this.emit("message.done", { ...base, text, voice_id: CUSTOMER_AGENT.voice_id });
    this.turnReply?.({ message_id, conversation_id: this.conv });
    this.turnReply = null;
    this.burnFuel("customer");
    if (opts.pauseAfter !== false) await sleep(Math.min(2200, 500 + text.length * 14));
    return message_id;
  }

  private async act(action: EventData<"ui.action">["action"], target: string, extra: { path?: string; say?: string; ms?: number } = {}) {
    const ms = extra.ms ?? (this.low ? 250 : 900);
    this.turnHandlers?.onTool?.("ui_action", { action, target, ...extra });
    this.emit("ui.action", { action, target, ...extra, ms });
    await sleep(ms + (this.low ? 100 : 350));
  }

  private burnFuel(kind: "customer" | string) {
    const t = Date.now();
    if (t - this.fuel.lastAt < 5000) return;
    this.fuel.lastAt = t;
    if (kind === "customer") {
      this.fuel.customer -= 0.0021;
      this.emit("agent.fuel", {
        agent_type: "customer",
        agent_ref: "customer:u_demo",
        remaining_usd: this.fuel.customer.toFixed(4),
        can_spend: true,
        cost_usd_last: "0.0021",
      });
    } else {
      const left = (this.fuel.sales[kind] ?? 2.5) - 0.0014;
      this.fuel.sales[kind] = left;
      this.emit("agent.fuel", {
        agent_type: "sales",
        agent_ref: `sales:${kind}`,
        remaining_usd: left.toFixed(4),
        can_spend: true,
        cost_usd_last: "0.0014",
      });
    }
  }

  private shopOf(p: ProductCard, cat: MockCatalogue) {
    return cat.shops.find((s) => s.id === p.shop_id || s.slug === p.shop_slug);
  }

  // ---- intent routing ------------------------------------------------------------------------
  private async route(raw: string) {
    const t = raw.toLowerCase();
    const cat = await this.cat();
    const pendingKeys = [...this.pending.keys()];

    if (/\b(approve|approved|confirm|go ahead and pay|pay now)\b/.test(t) && !/\b(don'?t|do not)\b/.test(t)) {
      const key = pendingKeys[pendingKeys.length - 1];
      if (!key) return void (await this.say("There's nothing waiting for your approval right now."));
      const p = this.pending.get(key)!;
      this.pending.delete(key);
      return p.approve();
    }
    if (/\b(reject|decline|don'?t approve|do not approve)\b/.test(t) && pendingKeys.length) {
      const key = pendingKeys[pendingKeys.length - 1];
      const p = this.pending.get(key)!;
      this.pending.delete(key);
      return void (await p.reject());
    }
    if (/exchange|caimex|data plan|airtime/.test(t)) return this.exchangeFlow();

    // "Negotiate the {title} for me" (product page CTA) or a product id.
    const named =
      cat.products.find((p) => t.includes(p.id.toLowerCase())) ??
      cat.products.find((p) => t.includes(p.title.toLowerCase())) ??
      (/negotiat|haggle|get me|buy/.test(t)
        ? cat.products.find((p) => p.title.length > 8 && t.includes(p.title.toLowerCase().split(",")[0]))
        : undefined);
    if (named && /negotiat|haggle|deal|buy|get/.test(t)) return this.negotiateNamed(named, raw);

    if (this.ctx.suggested && /\b(yes|yeah|sure|negotiate it|do it|go for it|please)\b/.test(t)) {
      const p = cat.products.find((x) => x.id === this.ctx.suggested);
      this.ctx.suggested = undefined;
      if (p) return this.negotiateNamed(p, raw);
    }
    const wantsSuit = /\bsuit|wedding|tux|blazer|outfit/.test(t);
    const wantsWatch = /\bwatch/.test(t);
    if (wantsSuit) return this.suitFlow(raw, wantsWatch);
    if (wantsWatch || (this.ctx.offered === "watch" && /\b(yes|yeah|sure|ok|okay|please|go|do it|get it)\b/.test(t)))
      return this.watchFlow(raw);
    if (this.ctx.offered === "watch" && /\b(no|not now|later|skip)\b/.test(t)) {
      this.ctx.offered = null;
      return void (await this.say("No problem. The suit is sorted; I'm here when you need anything else."));
    }
    if (/^(hi|hey|hello|mhoro|makadii|good (morning|afternoon|evening))\b/.test(t))
      return void (await this.say(
        "Mhoro! I'm your Musika agent. Tell me what you need and your budget. I'll find it, negotiate with the shop, and only pay when you approve.",
      ));
    if (/\b(thanks|thank you|ndatenda|cheers)\b/.test(t))
      return void (await this.say(this.ctx.forWedding ? "Anytime. Enjoy the wedding!" : "Anytime. I'm here when you need me."));
    if (/\b(wallet|balance|how much (do i|have i))\b/.test(t))
      return void (await this.say(
        `You have ${this.wallet.balance} tokens available${this.wallet.held ? `, and ${this.wallet.held} held in escrow until handover` : ""}.`,
      ));
    if (/find|show|looking for|need|want|search|any\b|got\b/.test(t)) return this.searchFlow(raw);
    await this.say(
      "I can search the market, negotiate with each shop's agent, and pay from escrow when you approve. Try: “I need a suit and a watch for a wedding, budget 900.”",
    );
  }

  // ---- flows ---------------------------------------------------------------------------------
  private async suitFlow(raw: string, wantsWatch: boolean) {
    const cat = await this.cat();
    const budget = parseBudget(raw) ?? this.ctx.budget ?? 900;
    Object.assign(this.ctx, { budget, wantsWatch: wantsWatch || this.ctx.wantsWatch, forWedding: /wedding/i.test(raw) || this.ctx.forWedding });
    const shop = cat.shops.find((s) => s.slug === "harare-tailoring") ?? cat.shops[0];
    const suits = cat.products.filter((p) => p.shop_id === shop.id && /suit|tux/i.test(`${p.category} ${p.title}`));
    const pick = suits.find((p) => p.id === "ht-p01") ?? suits[0];
    if (!pick) return void (await this.say("I couldn't find suits in the market right now."));

    await this.say(
      `${this.ctx.forWedding ? "Congratulations! " : ""}${wantsWatch ? "A suit and a watch" : "A suit"}${this.ctx.forWedding ? " for a wedding" : ""}, ${budget} tokens all-in. Let me look around the market.`,
    );
    await this.act("navigate", `shop-${shop.slug}`, { path: `/shop/${shop.slug}`, say: `Opening ${shop.name}…` });
    this.emit("search.results", { query: "wedding suit", products: suits.slice(0, 6) });
    await this.act("scroll_to", `product-${pick.id}`, { say: `Reading ${suits.length} suits…`, ms: 1100 });
    await this.act("highlight", `product-${pick.id}`, { say: `${pick.title} · ${pick.rating ?? 4.8}★` });
    await this.act("click", `product-${pick.id}`, { path: `/product/${pick.id}`, say: `Opening the ${pick.title.toLowerCase()}` });

    this.ctx.size ??= "40R";
    const cap = wantsWatch ? r5(budget * 0.39) : Math.min(budget, pick.price);
    await this.say(
      `The ${pick.title.toLowerCase()} from ${shop.name}: ${pick.price} listed, rated ${pick.rating ?? 4.8}. You were a ${this.ctx.size} last time, so I'll go with that. I'll negotiate with ${shop.agent_name} and keep the suit under ${cap}${wantsWatch ? " so there's room for the watch" : ""}.`,
      { pauseAfter: false },
    );
    await this.act("open_stage", "stage", { say: `Negotiating with ${shop.agent_name}`, ms: 600 });
    void this.runNegotiation(pick, cap, { reason: this.ctx.forWedding ? "My client has a wedding on Saturday." : undefined });
  }

  private async watchFlow(raw: string) {
    const cat = await this.cat();
    this.ctx.offered = null;
    const shop = cat.shops.find((s) => s.slug === "sable-and-steel") ?? cat.shops.find((s) => /watch/i.test(s.category ?? ""));
    if (!shop) return void (await this.say("I couldn't find a watch shop right now."));
    const budget = parseBudget(raw) ?? this.ctx.budget;
    const remaining = budget ? Math.max(0, budget - this.ctx.spent) : undefined;
    const watches = cat.products
      .filter((p) => p.shop_id === shop.id && /watch/i.test(`${p.category}`))
      .sort((a, b) => Number(/silver/i.test(b.title)) - Number(/silver/i.test(a.title)));
    const pick = watches.find((p) => p.id === "ss-p01") ?? watches[0];
    if (!pick) return void (await this.say("No watches in stock right now."));

    await this.say(
      remaining !== undefined
        ? `On it. You have ${remaining} tokens left in the budget. Heading to ${shop.name}.`
        : `On it. Heading to ${shop.name}.`,
    );
    await this.act("navigate", `shop-${shop.slug}`, { path: `/shop/${shop.slug}`, say: `Opening ${shop.name}…` });
    this.emit("search.results", { query: "silver watch", products: watches.slice(0, 6) });
    await this.act("highlight", `product-${pick.id}`, { say: `${pick.title} · ${pick.rating ?? 4.8}★` });
    await this.act("click", `product-${pick.id}`, { path: `/product/${pick.id}`, say: `Opening the ${pick.title.toLowerCase()}` });
    const cap = remaining !== undefined ? Math.min(remaining, pick.price) : r5(pick.price * 0.85);
    await this.say(
      `The ${pick.title.toLowerCase()}: ${pick.price} listed. ${shop.agent_name} is known to bundle, so I'll push for a strap too. Keeping it under ${cap}.`,
      { pauseAfter: false },
    );
    await this.act("open_stage", "stage", { say: `Negotiating with ${shop.agent_name}`, ms: 600 });
    void this.runNegotiation(pick, cap, {});
  }

  private async negotiateNamed(product: ProductCard, raw: string) {
    const cat = await this.cat();
    const shop = this.shopOf(product, cat);
    if (!shop) return void (await this.say("I couldn't reach that shop's agent."));
    const size = raw.match(/size\s+([\w.]+)/i)?.[1];
    if (size) this.ctx.size = size;
    const cap = parseBudget(raw) ?? r5(product.price * 0.8);
    await this.say(
      `On it. I'll negotiate the ${product.title.toLowerCase()}${size ? ` in ${size}` : ""} with ${shop.agent_name} at ${shop.name}, and keep it under ${cap}. Jump in any time.`,
      { pauseAfter: false },
    );
    await this.act("navigate", `product-${product.id}`, { path: `/product/${product.id}`, say: `Opening ${product.title}`, ms: 700 });
    await this.act("open_stage", "stage", { say: `Negotiating with ${shop.agent_name}`, ms: 500 });
    void this.runNegotiation(product, cap, {});
  }

  private async searchFlow(raw: string) {
    const cat = await this.cat();
    const stop = new Set("i im i'm a an the me for and to of some any find show looking need want search please can you get my with under budget tokens ait got do have is are".split(" "));
    const terms = raw
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !stop.has(w) && !/^\d+$/.test(w))
      .map((w) => w.replace(/(es|s)$/, ""));
    const max = parseBudget(raw);
    const scored = cat.products
      .map((p) => {
        const hay = `${p.title} ${p.category} ${p.color} ${p.shop_name}`.toLowerCase();
        return { p, score: terms.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0) };
      })
      .filter((x) => x.score > 0 && (max === undefined || x.p.price <= max))
      .sort((a, b) => b.score - a.score || (b.p.rating ?? 0) - (a.p.rating ?? 0))
      .map((x) => x.p)
      .slice(0, 6);
    if (!scored.length)
      return void (await this.say("I couldn't find that in the market yet. Try suits, watches, sneakers, dresses or leather bags."));
    await this.say(`Found ${scored.length} that fit. Here are the best rated.`, { pauseAfter: false });
    this.emit("search.results", { query: raw, products: scored });
    await sleep(600);
    this.ctx.suggested = scored[0].id;
    await this.say(`Want me to negotiate the ${scored[0].title.toLowerCase()}? Just say the word.`);
  }

  private async runNegotiation(product: ProductCard, maxBudget: number, ctx: { reason?: string }, id = `neg_${rid()}`) {
    const cat = await this.cat();
    const shop = this.shopOf(product, cat);
    if (!shop || this.neg) return;
    const epoch = this.epoch;
    const engine = new HaggleEngine(product, shop, maxBudget, ctx);
    this.neg = { id, engine, shop, product };
    this.emit("negotiation.started", {
      negotiation_id: id,
      product,
      shop: { id: shop.id, slug: shop.slug, name: shop.name, agent_name: shop.agent_name, voice_id: shop.voice_id, theme_color: shop.theme_color },
      max_budget: maxBudget,
    });
    await sleep(700);
    let seq = 0;
    for (let mv = engine.next(); mv; mv = engine.next()) {
      if (epoch !== this.epoch) return;
      seq++;
      this.emit("negotiation.move", {
        negotiation_id: id,
        seq,
        actor: mv.actor,
        move: mv.move,
        amount: mv.amount,
        text: mv.text,
        voice_id: mv.actor === "buyer" ? CUSTOMER_AGENT.voice_id : shop.voice_id,
      });
      this.burnFuel(mv.actor === "seller" ? shop.slug : "customer");
      await this.waitSpoken(id, seq, mv.text);
    }
    if (epoch !== this.epoch) return;
    this.neg = null;
    const done = engine.done!;
    const perk = engine.bonus;
    if (done.status === "walked") {
      this.emit("negotiation.settled", { negotiation_id: id, status: "walked" });
      await this.say(`No deal: ${shop.agent_name} wouldn't come down to your limit. Your tokens are safe. Want me to look elsewhere?`);
      return;
    }
    const price = done.price!;
    const saved = engine.list - price;
    this.emit("negotiation.settled", { negotiation_id: id, status: "settled", final_price: price, saved });
    await sleep(900);
    this.chain = this.chain.then(() => this.afterDeal(id, product, shop, price, saved, perk));
  }

  private waitSpoken(negId: string, seq: number, text: string) {
    const timeout = this.low ? Math.max(1100, text.length * 32) : Math.max(1600, text.length * 60);
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.ttsWaiters.delete(`${negId}:${seq}`);
        setTimeout(resolve, 350); // a breath between speakers
      };
      const timer = setTimeout(done, timeout);
      this.ttsWaiters.set(`${negId}:${seq}`, done);
    });
  }

  private async afterDeal(negId: string, product: ProductCard, shop: MockShop, price: number, saved: number, perk: string | null) {
    const escrow_id = `esc_${rid()}`;
    this.wallet = { balance: this.wallet.balance - price, held: this.wallet.held + price };
    this.emit("escrow.locked", { escrow_id, negotiation_id: negId, amount: price });
    this.emit("wallet.updated", { ...this.wallet });
    this.ctx.saved += saved;
    await this.say(
      `Deal at ${price}, you saved ${saved}${perk ? `, plus a free ${perk}` : ""}. I've locked ${price} tokens in escrow. Say “approve” to place the order.`,
      { pauseAfter: false },
    );
    const summary = `${product.title} from ${shop.name}${perk ? ` + free ${perk}` : ""} for ${price} AIT`;
    this.emit("approval.requested", { kind: "escrow", ref_id: escrow_id, amount: price, summary });

    const key = `escrow:${escrow_id}`;
    this.pending.set(key, {
      approve: async () => {
        const isSuit = /suit|tux|blazer/i.test(`${product.category} ${product.title}`);
        const order_id = `ord_${rid()}`;
        this.emit("order.updated", {
          order: {
            id: order_id,
            shop: { slug: shop.slug, name: shop.name },
            product,
            size: isSuit ? (this.ctx.size ?? null) : null,
            price,
            fulfilment: null,
            delivery_fee: 0,
            status: "placed",
            created_at: new Date().toISOString(),
          },
        });
        if (isSuit) {
          this.emit("booking.created", {
            booking_id: `bk_${rid()}`,
            ref: `HT-${Math.floor(1000 + Math.random() * 9000)}`,
            shop_name: shop.name,
            starts_at: nextWeekday(4, 10),
            kind: "fitting_call",
          });
          this.ctx.suitDone = true;
        } else this.ctx.watchDone = true;
        this.ctx.spent += price;
        // Escrow stays held until the handover QR is scanned (PLAN §11b).
        this.emit("wallet.updated", { ...this.wallet });
        const nextUp = isSuit && this.ctx.wantsWatch && !this.ctx.watchDone;
        if (nextUp) this.ctx.offered = "watch";
        await this.say(
          `Order placed. ${isSuit ? "Your fitting call is booked for Thursday at 10:00. " : ""}The ${price} tokens stay in escrow until you receive it.${
            nextUp ? " Now the watch: shall I get the silver automatic from Sable & Steel?" : ""
          }`,
        );
      },
      reject: async () => {
        this.wallet = { balance: this.wallet.balance + price, held: this.wallet.held - price };
        this.emit("escrow.refunded", { escrow_id, amount: price, ledger_n: 100 + this.seq });
        this.emit("wallet.updated", { ...this.wallet });
        await this.say(`Cancelled. ${price} tokens are back in your wallet.`);
      },
    });
  }

  private async exchangeFlow() {
    const plan = { slug: "starter", name: "Caimex Starter", price_usd: "1.20" };
    const ait_cost = 120;
    if (this.wallet.balance < ait_cost)
      return void (await this.say(`The ${plan.name} plan costs ${ait_cost} tokens, and you have ${this.wallet.balance}. Top up first?`));
    const order_id = `ex_${rid()}`;
    await this.say(
      `${this.ctx.saved ? `You saved ${this.ctx.saved} tokens today. ` : ""}The ${plan.name} plan is ${ait_cost} tokens ($${plan.price_usd}). I'll hold the tokens; approve and I'll buy it.`,
      { pauseAfter: false },
    );
    this.emit("exchange.status", { order_id, plan, ait_cost, status: "quoted" });
    await sleep(900);
    this.wallet = { balance: this.wallet.balance - ait_cost, held: this.wallet.held + ait_cost };
    this.emit("exchange.status", { order_id, plan, ait_cost, status: "held" });
    this.emit("wallet.updated", { ...this.wallet });
    this.emit("approval.requested", { kind: "exchange", ref_id: order_id, amount: ait_cost, summary: `${plan.name} plan for ${ait_cost} AIT` });
    this.pending.set(`exchange:${order_id}`, {
      approve: async () => {
        this.emit("exchange.status", { order_id, plan, ait_cost, status: "purchasing" });
        await sleep(1800);
        this.wallet = { ...this.wallet, held: this.wallet.held - ait_cost };
        this.emit("exchange.status", { order_id, plan, ait_cost, status: "completed" });
        this.emit("wallet.updated", { ...this.wallet });
        this.emit("caimex.account", { status: "active", credentials_sent: true });
        await this.say(`Done. ${plan.name} is active. Check your phone for the Caimex SMS.`);
      },
      reject: async () => {
        this.wallet = { balance: this.wallet.balance + ait_cost, held: this.wallet.held - ait_cost };
        this.emit("exchange.status", { order_id, plan, ait_cost, status: "refunded" });
        this.emit("wallet.updated", { ...this.wallet });
        await this.say("No problem. The tokens are back in your wallet.");
      },
    });
  }
}

let server: MockServer | null = null;
/** The page-wide mock backend (client only). */
export function getMockServer(): MockServer {
  server ??= new MockServer();
  return server;
}
