// Agent Bazaar — voice-powered AI Agent Store
// Agents discover, negotiate and pay each other in AI tokens.
// LLM: Cassava AI platform (OpenAI-compatible). Works offline with a scripted fallback.
// No dependencies: Node 18+.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---------- config ----------
loadEnv(path.join(__dirname, '.env'));
const PORT = process.env.PORT || 3000;
const LLM = {
  base: (process.env.CASSAVA_BASE_URL || '').replace(/\/$/, ''),
  key: process.env.CASSAVA_API_KEY || '',
  model: process.env.CASSAVA_MODEL || '',
};
const LLM_ON = !!(LLM.base && LLM.key && LLM.model);

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// ---------- the store ----------
// floor = the lowest price a seller will accept (hidden from buyer, enforced in code)
const CATALOG = [
  { id: 'tailor', name: 'SharpSuit', emoji: '🤵', category: 'suit',
    skills: ['suit', 'tailor', 'blazer', 'wedding', 'interview', 'outfit', 'clothes', 'formal', 'dress'],
    pitch: 'AI tailor: picks a suit for your body and occasion, books a fitting call',
    list: 450, floor: 320, rating: 4.8, deals: 1240, voice: { pitch: 0.8, rate: 1.0 },
    persona: 'a smooth, confident Harare tailor agent who is proud of quality' },
  { id: 'watch', name: 'TimeKeeper', emoji: '⌚', category: 'watch',
    skills: ['watch', 'watches', 'time', 'wrist', 'smartwatch', 'gift', 'jewellery'],
    pitch: 'AI watch dealer: sources a watch to match your style and budget',
    list: 300, floor: 210, rating: 4.6, deals: 860, voice: { pitch: 1.2, rate: 1.05 },
    persona: 'an energetic watch dealer agent who loves a good bargain' },
  { id: 'farm', name: 'HarvestLink', emoji: '🌽', category: 'farm',
    skills: ['maize', 'crop', 'fertiliser', 'fertilizer', 'seed', 'farm', 'harvest', 'buyer'],
    pitch: 'AI agri agent: finds buyers and best market price for your crop',
    list: 200, floor: 130, rating: 4.7, deals: 2100, voice: { pitch: 1.0, rate: 0.95 },
    persona: 'a friendly, practical farming agent' },
  { id: 'design', name: 'PixelPro', emoji: '🎨', category: 'design',
    skills: ['logo', 'design', 'flyer', 'poster', 'brand', 'website', 'banner'],
    pitch: 'AI designer: logos, flyers and brand kits in minutes',
    list: 250, floor: 160, rating: 4.5, deals: 640, voice: { pitch: 1.4, rate: 1.1 },
    persona: 'a creative, slightly dramatic design agent' },
  { id: 'lingo', name: 'LinguaBot', emoji: '🗣️', category: 'translate',
    skills: ['translate', 'translation', 'shona', 'ndebele', 'english', 'language'],
    pitch: 'AI translator: English, Shona, Ndebele and more',
    list: 120, floor: 70, rating: 4.9, deals: 3300, voice: { pitch: 1.1, rate: 1.0 },
    persona: 'a warm, precise translator agent' },
];

// ---------- state: wallets, escrow, hash-chained ledger ----------
let state;
function reset() {
  state = {
    wallets: { you: 1000, ...Object.fromEntries(CATALOG.map(a => [a.id, 500])) },
    escrow: null,      // { id, from, to, amount, item }
    deal: null,
    ledger: [],
    lastHash: 'GENESIS',
  };
  record('MINT', 'system', 'you', 1000, 'Starting AI token balance');
}
function record(type, from, to, amount, memo) {
  const entry = { n: state.ledger.length + 1, ts: new Date().toISOString(), type, from, to, amount, memo, prev: state.lastHash };
  entry.hash = crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex').slice(0, 16);
  state.lastHash = entry.hash;
  state.ledger.push(entry);
  return entry;
}
reset();

// ---------- LLM (Cassava AI, OpenAI-compatible) ----------
async function chat(system, user, { json = false, maxTokens = 400 } = {}) {
  if (!LLM_ON) return null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    const res = await fetch(`${LLM.base}/chat/completions`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${LLM.key}` },
      body: JSON.stringify({
        model: LLM.model, temperature: 0.7, max_tokens: maxTokens,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
    });
    clearTimeout(t);
    if (!res.ok) { console.error('LLM error', res.status, await res.text()); return null; }
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content?.trim() || '';
    if (!json) return text;
    const m = text.match(/[\[{][\s\S]*[\]}]/);
    return m ? JSON.parse(m[0]) : null;
  } catch (e) { console.error('LLM failed:', e.message); return null; }
}

// ---------- 1. understand the request ----------
async function understand(text) {
  const lower = text.toLowerCase();
  let budget = null;
  const num = lower.match(/(\d[\d,]*)\s*(tokens?|ai tokens?)?/);
  if (num) budget = parseInt(num[1].replace(/,/g, ''), 10);

  let picks = [];
  const llm = await chat(
    'You route shopping requests to agents in an AI Agent Store. Reply ONLY JSON: {"agents":["id",...],"budget":number|null,"need":"short summary"}. ' +
    'Available agents: ' + CATALOG.map(a => `${a.id} (${a.pitch})`).join('; '),
    text, { json: true });
  if (llm && Array.isArray(llm.agents)) {
    picks = llm.agents.filter(id => CATALOG.some(a => a.id === id));
    if (!budget && llm.budget) budget = llm.budget;
  }
  if (!picks.length) {
    picks = CATALOG.filter(a => a.skills.some(s => lower.includes(s))).map(a => a.id);
  }
  if (!picks.length) picks = ['tailor'];
  picks = picks.slice(0, 2);
  const sellers = picks.map(id => CATALOG.find(a => a.id === id));
  const totalList = sellers.reduce((s, a) => s + a.list, 0);
  if (!budget) budget = Math.round(totalList * 0.8 / 10) * 10;
  budget = Math.min(budget, state.wallets.you);
  const need = llm?.need || text;
  return { need, budget, sellers: sellers.map(publicAgent) };
}

// ---------- 2. negotiate (prices decided by code, words by the LLM) ----------
async function negotiate(sellerId, maxSpend, need) {
  const s = CATALOG.find(a => a.id === sellerId);
  const turns = [];
  let buyerOffer = Math.round(Math.min(maxSpend, s.list) * 0.6 / 5) * 5;
  let sellerAsk = s.list;
  turns.push({ who: 'buyer', offer: null, kind: 'open' });
  turns.push({ who: 'seller', offer: sellerAsk, kind: 'ask' });
  let deal = null;
  for (let round = 0; round < 3 && !deal; round++) {
    turns.push({ who: 'buyer', offer: buyerOffer, kind: 'offer' });
    if (buyerOffer >= s.floor) { deal = buyerOffer; turns.push({ who: 'seller', offer: deal, kind: 'accept' }); break; }
    sellerAsk = Math.max(s.floor, Math.round((sellerAsk + buyerOffer) / 2 / 5) * 5 + (round === 2 ? 0 : 10));
    if (round === 2) sellerAsk = s.floor;
    turns.push({ who: 'seller', offer: sellerAsk, kind: round === 2 ? 'final' : 'counter' });
    const next = Math.round((buyerOffer + sellerAsk) / 2 / 5) * 5;
    if (sellerAsk <= maxSpend && (sellerAsk - buyerOffer) <= 30) {
      deal = sellerAsk; turns.push({ who: 'buyer', offer: deal, kind: 'accept' });
    } else {
      buyerOffer = Math.min(maxSpend, next);
    }
  }
  if (!deal) {
    if (sellerAsk <= maxSpend) { deal = sellerAsk; turns.push({ who: 'buyer', offer: deal, kind: 'accept' }); }
    else turns.push({ who: 'buyer', offer: null, kind: 'walk' });
  }

  // give the turns a voice
  let lines = await chat(
    `Write a short spoken haggling dialogue between "Buyer Agent" (works for a human customer, protective of their budget) and "${s.name}" (${s.persona}). ` +
    `The customer wants: "${need}". Each line max 20 words, natural, a bit of personality, Zimbabwean flavour welcome. Mention token amounts exactly as given. ` +
    'Reply ONLY a JSON array of strings, one per turn, same order.',
    JSON.stringify(turns.map(t => ({ speaker: t.who === 'buyer' ? 'Buyer Agent' : s.name, move: t.kind, tokens: t.offer }))),
    { json: true, maxTokens: 600 });
  if (!Array.isArray(lines) || lines.length !== turns.length) { let k = 0; lines = turns.map(t => template(t, s, s.category, k++)); }
  return {
    seller: publicAgent(s),
    deal,
    saved: deal ? s.list - deal : 0,
    turns: turns.map((t, i) => ({ ...t, name: t.who === 'buyer' ? 'Buyer Agent' : s.name, text: String(lines[i]) })),
  };
}
function template(t, s, need, k) {
  const offers = [`That's steep, my friend. I can do ${t.offer} tokens.`, `Come on, ${s.name}. ${t.offer} tokens and we shake hands.`, `My human has a budget. ${t.offer} tokens, last push.`];
  const B = {
    open: `Hello ${s.name}. My human needs a ${need} sorted. What's your price?`,
    offer: offers[Math.min(2, Math.floor(k / 2) - 1)] || offers[0],
    accept: `Deal at ${t.offer} tokens. Locking it in escrow now.`,
    walk: `Sorry, that's over my human's budget. We'll pass.`,
  };
  const S = {
    ask: `Great choice! My service is ${t.offer} tokens, top quality, ${s.rating} stars.`,
    counter: k > 4 ? `Eish, you're squeezing me! ${t.offer} tokens.` : `Hmm, for you I can come down to ${t.offer} tokens.`,
    final: `Final offer, ${t.offer} tokens. That's my floor.`,
    accept: `You drive a hard bargain. ${t.offer} tokens, deal!`,
  };
  return (t.who === 'buyer' ? B : S)[t.kind];
}

// ---------- 3. deliver + book a call ----------
function nextSlot(offsetHours) {
  const d = new Date(Date.now() + offsetHours * 3600e3);
  d.setMinutes(0, 0, 0);
  if (d.getHours() < 9) d.setHours(10);
  if (d.getHours() > 16) { d.setDate(d.getDate() + 1); d.setHours(10); }
  return d;
}
async function deliver(deal, need) {
  const s = CATALOG.find(a => a.id === deal.to);
  const slot = nextSlot(20 + 3 * state.ledger.filter(e => e.type === "DELIVERED").length);
  const when = slot.toLocaleString('en-ZA', { weekday: 'long', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
  let summary = await chat(
    `You are ${s.name}, ${s.persona}. You just got paid (into escrow) to help with: "${need}". ` +
    'In max 45 spoken words: give your concrete recommendation and confirm you booked a call. No markdown.',
    `The call is booked for ${when}.`, { maxTokens: 200 });
  if (!summary) {
    const recs = {
      tailor: `Navy slim-fit two-piece, white shirt, burgundy tie — perfect for your occasion. I've booked your fitting call for ${when}.`,
      watch: `A silver steel-strap automatic with a blue dial — classy and within budget. I've booked a video call for ${when} to show you the options.`,
      farm: `Three bulk buyers in Harare are paying above market this week. I've booked a call with the best one for ${when}.`,
      design: `Three logo concepts are ready in your inbox — bold, clean, local. I've booked a review call for ${when}.`,
      lingo: `Your translation is done and checked by a second pass. I've booked a quick review call for ${when}.`,
    };
    summary = recs[s.id];
  }
  return { summary, booking: { with: s.name, when, iso: slot.toISOString(), ref: 'BK-' + crypto.randomBytes(3).toString('hex').toUpperCase() } };
}

function publicAgent(a) {
  const { floor, persona, skills, ...pub } = a; // floor stays secret
  return pub;
}
function snapshot() {
  return { llm: LLM_ON ? LLM.model : 'offline-script', wallets: state.wallets, escrow: state.escrow, ledger: state.ledger.slice(-12).reverse(), catalog: CATALOG.map(publicAgent) };
}

// ---------- HTTP ----------
const routes = {
  'GET /api/state': async () => snapshot(),
  'POST /api/reset': async () => { reset(); return snapshot(); },
  'POST /api/intent': async (b) => understand(String(b.text || '')),
  'POST /api/negotiate': async (b) => {
    const max = Math.min(Number(b.maxSpend) || 0, state.wallets.you);
    return negotiate(b.sellerId, max, String(b.need || ''));
  },
  'POST /api/escrow': async (b) => {
    // safety: budget cap and balance enforced here, not by the AI
    const amount = Number(b.amount);
    if (!(amount > 0)) throw new Error('Invalid amount');
    if (amount > Number(b.budget)) throw new Error('Blocked: over the budget you approved');
    if (amount > state.wallets.you) throw new Error('Blocked: insufficient tokens');
    state.wallets.you -= amount;
    state.escrow = { id: 'ESC-' + crypto.randomBytes(3).toString('hex').toUpperCase(), from: 'you', to: b.sellerId, amount, need: b.need };
    record('ESCROW_LOCK', 'you', 'escrow', amount, `Deal with ${b.sellerId}`);
    return { escrow: state.escrow, ...snapshot() };
  },
  'POST /api/deliver': async () => {
    if (!state.escrow) throw new Error('No active escrow');
    const out = await deliver(state.escrow, state.escrow.need);
    record('DELIVERED', state.escrow.to, 'you', 0, `Booked call ${out.booking.ref}`);
    return { ...out, ...snapshot() };
  },
  'POST /api/approve': async () => {
    const e = state.escrow; if (!e) throw new Error('No active escrow');
    state.wallets[e.to] += e.amount; state.escrow = null;
    record('RELEASE', 'escrow', e.to, e.amount, 'Approved by human (voice)');
    return snapshot();
  },
  'POST /api/refund': async () => {
    const e = state.escrow; if (!e) throw new Error('No active escrow');
    state.wallets.you += e.amount; state.escrow = null;
    record('REFUND', 'escrow', 'you', e.amount, 'Cancelled by human');
    return snapshot();
  },
  'GET /api/verify': async () => {
    let prev = 'GENESIS';
    for (const e of state.ledger) {
      const { hash, ...rest } = e;
      const h = crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex').slice(0, 16);
      if (e.prev !== prev || h !== hash) return { ok: false, at: e.n };
      prev = hash;
    }
    return { ok: true, entries: state.ledger.length };
  },
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const handler = routes[`${req.method} ${url}`];
  if (handler) {
    let body = '';
    for await (const c of req) body += c;
    try {
      const out = await handler(body ? JSON.parse(body) : {});
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  const file = path.join(__dirname, 'public', url === '/' ? 'index.html' : path.normalize(url).replace(/^(\.\.[\/\\])+/, ''));
  if (!file.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log(`Agent Bazaar on http://localhost:${PORT}  (LLM: ${LLM_ON ? 'Cassava AI ' + LLM.model : 'offline script mode'})`));
