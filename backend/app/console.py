"""/console: a single-page test console served by the backend (Lane I).

It drives the REAL APIs so humans can try the agents before Lane P's wave-2 UI is merged:
chat (Caimex concierge, SSE), live voice (Gemini Live, ephemeral token), the event stream (WS),
negotiation audio (Caimex TTS, with tts.done acks), approvals, orders + handover, wallet, ledger verify,
owner view, refuel and exchange. It is not the product UI. That is `frontend/` (Lane P).
"""
from fastapi import APIRouter
from fastapi.responses import HTMLResponse

from app.config import settings

router = APIRouter(tags=["console"])


@router.get("/console", response_class=HTMLResponse, include_in_schema=False)
async def console() -> str:
    return PAGE.replace("__IMG_BASE__", settings.public_web_url or "")


PAGE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>musika AI · agent console</title>
<style>
:root{--bg:#0A0A0B;--s:#131316;--s2:#1B1B20;--b:#26262C;--t:#F5F5F4;--m:#A1A1AA;--ok:#4ADE80;--bad:#F87171;
--g:linear-gradient(120deg,#FF8A3D,#FF4D8D,#8B6CFF)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--t);font:14px/1.45 ui-sans-serif,system-ui,-apple-system,Segoe UI,Inter,sans-serif}
header{display:flex;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid var(--b);flex-wrap:wrap}
.brand{font-weight:700;font-size:18px;letter-spacing:-.02em}.brand b{background:var(--g);-webkit-background-clip:text;color:transparent}
.pill{padding:4px 10px;border:1px solid var(--b);border-radius:999px;color:var(--m);font-size:12px}
input,select,button,textarea{font:inherit;color:var(--t);background:var(--s2);border:1px solid var(--b);border-radius:10px;padding:8px 10px}
button{cursor:pointer;background:var(--t);color:#000;border:0;font-weight:600}button.ghost{background:var(--s2);color:var(--t);border:1px solid var(--b)}
button.glow{background:var(--g);color:#fff}button:disabled{opacity:.5;cursor:default}
main{display:grid;grid-template-columns:1.1fr 1fr .9fr;gap:14px;padding:14px;height:calc(100vh - 62px)}
@media(max-width:1000px){main{grid-template-columns:1fr;height:auto}}
section{background:var(--s);border:1px solid var(--b);border-radius:14px;display:flex;flex-direction:column;min-height:0;overflow:hidden}
section h2{margin:0;padding:10px 14px;font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:var(--m);border-bottom:1px solid var(--b);display:flex;justify-content:space-between;align-items:center}
.scroll{overflow:auto;padding:12px 14px;flex:1}
.msg{margin:0 0 10px;max-width:92%}.msg .who{font-size:11px;color:var(--m);margin-bottom:2px}
.msg .bub{background:var(--s2);border:1px solid var(--b);padding:8px 11px;border-radius:12px;white-space:pre-wrap}
.msg.user{margin-left:auto}.msg.user .bub{background:#1f2937}.msg.store .bub{border-color:#3b2a1a;background:#1d1610}
.tag{font-size:10px;padding:1px 6px;border-radius:999px;border:1px solid var(--b);margin-left:6px;color:var(--m)}
.composer{display:flex;gap:8px;padding:10px;border-top:1px solid var(--b)}.composer input{flex:1}
.orb{width:38px;height:38px;border-radius:50%;background:var(--g);filter:saturate(.7);transition:transform .15s,filter .3s;box-shadow:0 0 24px #ff4d8d55}
.orb.live{animation:breathe 1.4s infinite;filter:saturate(1.2)}@keyframes breathe{50%{transform:scale(1.12);box-shadow:0 0 40px #8b6cffaa}}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.card{background:var(--s2);border:1px solid var(--b);border-radius:12px;overflow:hidden;transition:box-shadow .3s}
.card img{width:100%;aspect-ratio:4/5;object-fit:cover;background:#222;display:block}.card .p{padding:8px}
.card.hl{box-shadow:0 0 0 2px #ff4d8d,0 0 30px #8b6cff88}.price{font-family:ui-monospace,monospace}
.act{font-family:ui-monospace,monospace;font-size:12px;color:#c4b5fd;margin:2px 0}
.screen{min-height:90px;border-bottom:1px solid var(--b);padding:10px 14px}.path{font-family:ui-monospace,monospace;color:var(--m)}
.box{border:1px solid var(--b);border-radius:12px;padding:10px;margin-bottom:10px;background:var(--s2)}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.muted{color:var(--m)}.big{font-size:22px;font-weight:700;font-family:ui-monospace,monospace}
.thread{height:6px;border-radius:9px;background:var(--b);position:relative;margin:10px 0}.thread i{position:absolute;top:0;height:6px;border-radius:9px;background:var(--g)}
.ev{font-family:ui-monospace,monospace;font-size:11px;color:var(--m);border-bottom:1px dashed #222;padding:3px 0;word-break:break-all}
.ok{color:var(--ok)}.bad{color:var(--bad)}
#login{position:fixed;inset:0;background:#000c;display:flex;align-items:center;justify-content:center;z-index:9}
#login .box{width:340px;background:var(--s)}
</style></head><body>
<div id="login"><div class="box">
  <div class="brand" style="margin-bottom:10px">musika <b>AI</b> · console</div>
  <div class="row" style="margin-bottom:8px"><select id="lmode"><option value="customer">Customer</option><option value="owner">Shop owner</option><option value="admin">Admin</option></select></div>
  <div id="lcust"><input id="lphone" value="+263771000001" style="width:100%;margin-bottom:8px"></div>
  <div id="lshop" style="display:none"><select id="lslug" style="width:100%;margin-bottom:8px"></select></div>
  <input id="lpin" value="1234" type="password" style="width:100%;margin-bottom:10px" placeholder="PIN">
  <button id="lgo" style="width:100%">Sign in</button>
  <p class="muted" style="font-size:12px">Demo customer Tine: +263771000001 · 1234. Owners: any shop · 1234.</p>
  <p id="lerr" class="bad"></p>
</div></div>
<header>
  <div class="brand">musika <b>AI</b></div><span class="pill" id="who">—</span><span class="pill" id="net">offline</span>
  <span class="pill">wallet <b id="bal" class="price">–</b> · held <b id="held" class="price">–</b></span>
  <span class="pill" id="fuel">fuel –</span>
  <span style="flex:1"></span>
  <button class="ghost" id="verify">Verify ledger</button><button class="ghost" id="reset" style="display:none">Demo reset</button><button class="ghost" id="logout">Sign out</button>
</header>
<main>
  <section><h2>Conversation <span class="row"><span class="orb" id="orb"></span><button class="glow" id="voice">🎙 Talk live</button></span></h2>
    <div class="scroll" id="chat"></div>
    <div class="composer"><input id="text" placeholder="e.g. I have a wedding on Saturday, find me a navy suit, budget 400"><button id="send">Send</button></div>
  </section>
  <section><h2>Agent's screen <span class="path" id="path">/</span></h2>
    <div class="screen" id="actions"><div class="muted">The agent's UI actions (computer use) show up here.</div></div>
    <div class="scroll"><div id="query" class="muted"></div><div class="cards" id="cards"></div></div>
  </section>
  <section><h2>Deal · money · events</h2>
    <div class="scroll">
      <div id="nego"></div><div id="approvals"></div><div id="orders"></div><div id="owner"></div>
      <div class="box"><div class="row"><b>Exchange</b><span class="muted" id="xprev"></span></div>
        <div class="row" style="margin-top:6px"><button class="ghost" id="xquote">Quote Starter plan</button><button class="ghost" id="refuel">Refuel my agent · 100 AIT</button></div><div id="xout" class="muted"></div></div>
      <div class="box"><b>Event stream</b><div id="events" style="max-height:260px;overflow:auto"></div></div>
    </div>
  </section>
</main>
<audio id="player"></audio>
<script type="module">
const IMG = "__IMG_BASE__";
const $ = id => document.getElementById(id);
let S = JSON.parse(localStorage.getItem("musika_console") || "null");
let ws, conv = null, lastEv = 0;
const drafts = {}, seen = new Set();
const api = async (path, body, method) => {
  const r = await fetch(path, {method: method || (body ? "POST" : "GET"), headers: {"Content-Type":"application/json", ...(S?.token ? {Authorization:`Bearer ${S.token}`} : {})}, body: body ? JSON.stringify(body) : undefined});
  const t = await r.text(); let j; try { j = JSON.parse(t) } catch { j = t }
  if (!r.ok) throw new Error(j?.error?.message || r.statusText); return j;
};
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const img = u => u ? (IMG ? IMG + u : u) : "";

// ── login ──
$("lmode").onchange = () => { const m = $("lmode").value; $("lcust").style.display = m === "owner" ? "none" : ""; $("lshop").style.display = m === "owner" ? "" : "none"; if (m === "admin") $("lphone").value = "+263770000000"; };
const SHOPS = {};
api("/shops").then(sh => sh.forEach(s => SHOPS[s.slug] = s.agent_name) || sh).then(sh => $("lslug").innerHTML = sh.map(s => `<option value="${s.slug}">${esc(s.name)} · ${esc(s.agent_name)}</option>`).join(""));
$("lgo").onclick = async () => {
  try {
    const m = $("lmode").value;
    const r = m === "owner" ? await api("/owner/login", {shop_slug: $("lslug").value, pin: $("lpin").value})
                            : await api("/auth/login", {phone: $("lphone").value, pin: $("lpin").value});
    S = {token: r.token, user: r.user, shop: r.shop}; localStorage.setItem("musika_console", JSON.stringify(S)); start();
  } catch (e) { $("lerr").textContent = e.message; }
};
$("logout").onclick = () => { localStorage.removeItem("musika_console"); location.reload(); };
if (S) start();

async function start() {
  $("login").style.display = "none";
  const u = S.user; $("who").textContent = `${u.name || u.phone} · ${u.role}${S.shop ? " · " + S.shop.name : ""}`;
  if (u.role === "admin") $("reset").style.display = "";
  connect(u.role === "owner" ? `shop:${u.shop_id}` : `user:${u.id}`);
  if (u.role === "owner") { $("text").disabled = $("send").disabled = $("voice").disabled = true; loadOwner(); }
  else { refreshWallet(); loadOrders(); loadFuel(); preview(); }
}

// ── realtime ──
function connect(room) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws?room=${encodeURIComponent(room)}&token=${S.token}&since=${lastEv}`);
  ws.onopen = () => { $("net").textContent = "live"; $("net").className = "pill ok"; ws.send(JSON.stringify({type:"hello", device:"stage"})); };
  ws.onclose = () => { $("net").textContent = "reconnecting…"; $("net").className = "pill bad"; setTimeout(() => connect(room), 1500); };
  ws.onmessage = e => { const ev = JSON.parse(e.data); if (ev.id) { if (seen.has(ev.id)) return; seen.add(ev.id); lastEv = Math.max(lastEv, ev.id); } onEvent(ev); };
  setInterval(() => ws.readyState === 1 && ws.send('{"type":"ping"}'), 20000);
}
function logEv(ev) { if (ev.type === "pong" || ev.type === "message.delta") return; const d = document.createElement("div"); d.className = "ev"; d.textContent = `${ev.type} ${JSON.stringify(ev.data || {}).slice(0, 180)}`; $("events").prepend(d); }

function onEvent(ev) {
  logEv(ev); const d = ev.data || {};
  switch (ev.type) {
    case "message.user": if (d.conversation_id) conv = d.conversation_id; addMsg("user", "You", d.text, d.mode, d.message_id); break;
    case "message.delta": { const k = d.message_id; drafts[k] = (drafts[k] || "") + (d.text_delta || ""); addMsg(roleOf(d), nameOf(d), drafts[k], "", k, true); break; }
    case "message.done": if (d.conversation_id) conv = d.conversation_id; addMsg(roleOf(d), nameOf(d), d.text, d.mode, d.message_id); break;
    case "ui.action": uiAction(d); break;
    case "search.results": $("query").textContent = `Search: “${d.query}” · ${d.products.length} results`; $("cards").innerHTML = d.products.map(card).join(""); break;
    case "negotiation.started": nego = {id: d.negotiation_id, list: d.product.price, budget: d.max_budget, moves: [], shop: d.shop, product: d.product}; drawNego(); break;
    case "negotiation.move": if (nego && nego.id === d.negotiation_id) { nego.moves.push(d); drawNego(); } speak(d); break;
    case "negotiation.human": if (nego) { nego.rule = d.instruction; if (d.new_max_budget) nego.budget = d.new_max_budget; drawNego(); } break;
    case "negotiation.settled": if (nego) { nego.settled = d; drawNego(); } break;
    case "approval.requested": drawApproval(d); break;
    case "wallet.updated": $("bal").textContent = d.balance; $("held").textContent = d.held; break;
    case "order.updated": case "handover.completed": case "booking.created": S.user.role === "owner" ? loadOwner() : loadOrders(); break;
    case "agent.fuel": $("fuel").textContent = `fuel ${d.agent_ref}: ${d.remaining_usd == null ? "∞" : "$" + Number(d.remaining_usd).toFixed(3)}`; break;
    case "exchange.status": $("xout").innerHTML = `Exchange ${esc(d.kind || "")} <b>${esc(d.status)}</b> ${d.ait_cost ? d.ait_cost + " AIT" : ""} ${esc(d.error || "")}`; break;
    case "error": addMsg("store", "system", `⚠ ${d.message || d.code}`); break;
  }
}
const roleOf = d => d.role === "store_agent" ? "store" : d.role === "user" ? "user" : "agent";
const nameOf = d => d.role === "store_agent" ? (d.agent_name || SHOPS[(d.agent_id || "").replace(/^sales:/, "")] || d.agent_id || "Shop agent") : "Your agent";

function addMsg(role, who, text, mode, id, partial) {
  if (!text) return; let el = id && document.getElementById("m-" + id);
  if (!el) { el = document.createElement("div"); el.className = "msg " + role; if (id) el.id = "m-" + id; $("chat").append(el); }
  el.innerHTML = `<div class="who">${esc(who)}${mode ? `<span class="tag">${esc(mode)}</span>` : ""}${partial ? '<span class="tag">…</span>' : ""}</div><div class="bub">${esc(text)}</div>`;
  $("chat").scrollTop = 1e9;
}
function card(p) { return `<div class="card" id="c-${p.id}"><img src="${img(p.thumb_url || p.image_url)}" onerror="this.style.display='none'"><div class="p"><div>${esc(p.title)}</div><div class="muted">${esc(p.shop_name || p.shop_id)}</div><div class="price">${p.price} AIT</div><button class="ghost" style="margin-top:6px;width:100%" onclick="window.haggle('${p.id}',${p.price})">Haggle</button></div></div>`; }
function uiAction(a) {
  const line = document.createElement("div"); line.className = "act";
  line.textContent = `👻 ${a.action} → ${a.target || ""}${a.text ? ` “${a.text}”` : ""}${a.value ? ` = ${a.value}` : ""}${a.path ? ` ${a.path}` : ""}${a.say ? ` · ${a.say}` : ""}`;
  $("actions").prepend(line); if (a.path) $("path").textContent = a.path;
  const m = /^product-(.+)$/.exec(a.target || ""); if (m && ["highlight","click","scroll_to"].includes(a.action)) { document.querySelectorAll(".card.hl").forEach(c => c.classList.remove("hl")); $("c-" + m[1])?.classList.add("hl"); }
}

// ── chat ──
async function send(text) {
  if (!text) return; $("text").value = "";
  const r = await fetch("/agent/turn", {method:"POST", headers:{"Content-Type":"application/json", Authorization:`Bearer ${S.token}`}, body: JSON.stringify({conversation_id: conv, text, mode:"chat", net:"normal", page: $("path").textContent})});
  const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = "";
  while (true) { const {done, value} = await reader.read(); if (done) break; buf += dec.decode(value, {stream:true});
    const m = /"conversation_id"\s*:\s*"([^"]+)"/.exec(buf); if (m) conv = m[1]; }
}
$("send").onclick = () => send($("text").value.trim());
$("text").onkeydown = e => e.key === "Enter" && send($("text").value.trim());
window.haggle = async (pid, price) => { const b = prompt("Max budget (AIT)?", Math.round(price * 0.8)); if (b) { try { await api("/negotiations", {product_id: pid, max_budget: +b}); } catch (e) { alert(e.message) } } };

// ── negotiation theatre (lite) ──
let nego = null, audioQ = Promise.resolve();
function drawNego() {
  if (!nego) return; const n = nego, last = n.moves.at(-1);
  const buyer = [...n.moves].reverse().find(m => m.actor === "buyer" && m.amount)?.amount, seller = [...n.moves].reverse().find(m => m.actor === "seller" && m.amount)?.amount;
  const L = n.list || 1, pct = v => Math.max(0, Math.min(100, (v / L) * 100));
  $("nego").innerHTML = `<div class="box"><div class="row"><b>Negotiation</b><span class="muted">${esc(n.product?.title)} · ${esc(n.shop?.agent_name)} (${esc(n.shop?.name)})</span></div>
   <div class="row" style="justify-content:space-between;margin-top:6px"><span>You <b class="price">${buyer ?? "–"}</b></span><span class="big">${last?.amount ?? "–"}</span><span>${esc(n.shop?.agent_name)} <b class="price">${seller ?? "–"}</b></span></div>
   <div class="thread">${buyer ? `<i style="left:0;width:${pct(buyer)}%;opacity:.6"></i>` : ""}${seller ? `<i style="left:${pct(buyer || 0)}%;width:${Math.max(1, pct(seller) - pct(buyer || 0))}%"></i>` : ""}</div>
   <div class="muted">List ${L} · budget ${n.budget}${n.rule ? ` · rule: “${esc(n.rule)}”` : ""}</div>
   ${n.settled ? `<div class="big ${n.settled.status === "settled" ? "ok" : "bad"}" style="margin-top:6px">${n.settled.status === "settled" ? `Deal. ${n.settled.final_price} tokens · saved ${n.settled.saved}` : "No deal. Tokens safe."}</div>` :
   `<div class="row" style="margin-top:8px"><input id="hum" placeholder="Interrupt: don't go above 320, ask for a free tie" style="flex:1"><button class="ghost" id="humgo">Tell agent</button></div>`}</div>`;
  const hg = $("humgo"); if (hg) hg.onclick = () => api(`/negotiations/${n.id}/human`, {instruction: $("hum").value}).catch(e => alert(e.message));
}
function speak(m) {
  audioQ = audioQ.then(() => new Promise(res => {
    const ack = () => { ws?.readyState === 1 && ws.send(JSON.stringify({type:"tts.done", negotiation_id: m.negotiation_id, seq: m.seq})); res(); };
    if (!m.audio_url) return setTimeout(ack, 300);
    const p = $("player"); p.src = m.audio_url; p.onended = ack; p.onerror = ack; p.play().catch(ack);
  }));
}

// ── approvals / orders / wallet ──
function drawApproval(d) {
  const el = document.createElement("div"); el.className = "box"; el.innerHTML = `<b>Approve?</b> <span class="muted">${esc(d.kind)}</span><div>${esc(d.summary)}</div><div class="big">${d.amount} AIT</div><div class="row"><button>Approve</button><button class="ghost">Reject</button></div>`;
  const [a, r] = el.querySelectorAll("button");
  const go = dec => api(`/approvals/${d.kind}/${d.ref_id}`, {decision: dec}).then(() => { el.innerHTML = `<span class="ok">${dec}d ✓</span>`; refreshWallet(); loadOrders(); }).catch(e => alert(e.message));
  a.onclick = () => go("approve"); r.onclick = () => go("reject"); $("approvals").prepend(el);
}
async function refreshWallet() { try { const w = await api("/wallet"); $("bal").textContent = w.balance; $("held").textContent = w.held; } catch {} }
async function loadOrders() {
  try {
    const os = await api("/orders"); if (!os.length) { $("orders").innerHTML = ""; return; }
    const full = await Promise.all(os.slice(0, 4).map(o => api(`/orders/${o.id}`)));
    $("orders").innerHTML = full.map(o => `<div class="box"><div class="row"><b>Order</b><span class="tag">${esc(o.status)}</span></div><div>${esc(o.product?.title)} · ${esc(o.shop?.name)} · <span class="price">${o.price} AIT</span></div>
      ${o.handover ? `<div class="muted" style="margin-top:4px">Handover code (show the shop): <b class="big">${esc(o.handover.code6)}</b></div><div class="ev">${esc(o.handover.qr_payload)}</div>` : ""}</div>`).join("");
  } catch {}
}
async function loadFuel() { try { const f = await api(`/agents/fuel?agent_type=customer&agent_ref=${S.user.id}`); $("fuel").textContent = `fuel: ${f.remaining_usd == null ? "∞" : "$" + Number(f.remaining_usd).toFixed(3)}`; } catch {} }
async function preview() { try { const p = await api("/exchange/preview"); $("xprev").textContent = JSON.stringify(p).slice(0, 120); } catch {} }
$("xquote").onclick = async () => { try { const q = await api("/exchange/quote", {kind:"plan", plan:"starter"}); const o = await api("/exchange/orders", {quote_id: q.quote_id}); $("xout").textContent = `Quote ${q.ait_cost} AIT → order ${o.order_id}: approve the card above`; } catch (e) { $("xout").textContent = e.message; } };
$("refuel").onclick = async () => { try { const r = await api(`/agents/customer/${S.user.id}/refuel`, {ait: 100}); $("xout").textContent = "Refuel: " + JSON.stringify(r).slice(0, 160); loadFuel(); refreshWallet(); } catch (e) { $("xout").textContent = e.message; } };
$("verify").onclick = async () => { const v = await api("/ledger/verify"); alert(`Ledger ${v.ok ? "intact ✓" : "BROKEN at " + v.broken_at} · ${v.entries} entries · zero-sum ${v.zero_sum}`); };
$("reset").onclick = async () => { if (confirm("Reset all demo state?")) { await api("/admin/demo/reset", {}); location.reload(); } };

// ── owner ──
async function loadOwner() {
  try {
    const [os, e] = await Promise.all([api("/owner/orders"), api("/owner/earnings")]);
    $("bal").textContent = e.balance; $("held").textContent = "–";
    $("owner").innerHTML = `<div class="box"><b>Scan handover</b><div class="row" style="margin-top:6px"><select id="oid">${os.map(o => `<option value="${o.id}">${esc(o.product?.title)} · ${o.price} · ${o.status}</option>`).join("")}</select><input id="otok" placeholder="6-digit code or QR text" style="flex:1"><button id="oscan">Release</button></div>
      <div class="row" style="margin-top:6px"><button class="ghost" id="oready">Mark ready</button><button class="ghost" id="orefuel">Refuel ${esc(S.shop?.slug)} agent · 200 AIT</button></div><div id="oout" class="muted"></div></div>
      <div class="box"><b>Earnings</b> <span class="big">${e.balance} AIT</span> <span class="muted">${e.deals} deals · avg discount ${e.avg_discount_pct}%</span></div>`;
    $("oscan").onclick = () => api(`/orders/${$("oid").value}/handover`, {token: $("otok").value.trim()}).then(r => { $("oout").innerHTML = `<span class="ok">Handed over ✓ ledger #${r.ledger_n}</span>`; loadOwner(); }).catch(er => $("oout").innerHTML = `<span class="bad">${esc(er.message)}</span>`);
    $("oready").onclick = () => api(`/owner/orders/${$("oid").value}/status`, {status:"ready_for_pickup"}).then(loadOwner).catch(er => alert(er.message));
    $("orefuel").onclick = () => api(`/agents/sales/${S.shop.slug}/refuel`, {ait: 200}).then(r => $("oout").textContent = "Refuel: " + JSON.stringify(r).slice(0, 160)).catch(er => $("oout").textContent = er.message);
  } catch (er) { $("owner").innerHTML = `<div class="bad">${esc(er.message)}</div>`; }
}

// ── live voice (Gemini Live, ephemeral token from our backend) ──
let live = null;
$("voice").onclick = () => live ? stopLive() : startLive().catch(e => { alert("Live voice: " + e.message); stopLive(); });
async function startLive() {
  $("voice").disabled = true;
  const t = await api("/agent/live-token", {conversation_id: conv, page: $("path").textContent});
  if (t.provider !== "gemini") throw new Error("Gemini unavailable (got " + t.provider + "); use chat");
  conv = t.conversation_id;
  const { GoogleGenAI } = await import("https://esm.sh/@google/genai@1");
  const ai = new GoogleGenAI({ apiKey: t.token, httpOptions: { apiVersion: "v1alpha" } });
  const out = new AudioContext({ sampleRate: 24000 }); let playAt = 0; const sources = new Set();
  let userText = "", agentText = "";
  const flush = async () => { const u = userText.trim(), a = agentText.trim(); userText = agentText = "";
    if (u) await api("/agent/live/transcript", {conversation_id: conv, role:"user", text: u, device:"phone"});
    if (a) await api("/agent/live/transcript", {conversation_id: conv, role:"agent", text: a}); };
  const play = b64 => { const bin = atob(b64), n = bin.length / 2, f = new Float32Array(n); for (let i = 0; i < n; i++) { let v = bin.charCodeAt(2*i) | (bin.charCodeAt(2*i+1) << 8); if (v >= 32768) v -= 65536; f[i] = v / 32768; }
    const buf = out.createBuffer(1, n, 24000); buf.copyToChannel(f, 0); const s = out.createBufferSource(); s.buffer = buf; s.connect(out.destination);
    playAt = Math.max(playAt, out.currentTime); s.start(playAt); playAt += buf.duration; sources.add(s); s.onended = () => sources.delete(s); };
  const session = await ai.live.connect({ model: t.model, config: t.config, callbacks: {
    onmessage: async msg => {
      if (msg.toolCall) {
        const functionResponses = await Promise.all(msg.toolCall.functionCalls.map(async fc => {
          const r = await api("/agent/live/tool", {conversation_id: conv, call_id: fc.id, name: fc.name, args: fc.args || {}});
          return { id: fc.id, name: fc.name, response: r.result }; }));
        session.sendToolResponse({ functionResponses }); return; }
      const sc = msg.serverContent; if (!sc) return;
      if (sc.inputTranscription?.text) { userText += sc.inputTranscription.text; addMsg("user", "You", userText, "live", "live-u", true); }
      if (sc.outputTranscription?.text) { agentText += sc.outputTranscription.text; addMsg("agent", "Your agent", agentText, "live", "live-a", true); }
      for (const p of sc.modelTurn?.parts || []) if (p.inlineData?.data) play(p.inlineData.data);
      if (sc.interrupted) { sources.forEach(s => s.stop()); sources.clear(); playAt = 0; }
      if (sc.turnComplete) { document.getElementById("m-live-u")?.remove(); document.getElementById("m-live-a")?.remove(); flush(); }
    },
    onerror: e => console.warn("live error", e), onclose: () => stopLive() } });
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  const inp = new AudioContext({ sampleRate: 16000 }); const src = inp.createMediaStreamSource(mic); const proc = inp.createScriptProcessor(2048, 1, 1);
  proc.onaudioprocess = e => { const f = e.inputBuffer.getChannelData(0); const i16 = new Int16Array(f.length); for (let i = 0; i < f.length; i++) i16[i] = Math.max(-1, Math.min(1, f[i])) * 32767;
    let s = ""; const u8 = new Uint8Array(i16.buffer); for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    session.sendRealtimeInput({ audio: { data: btoa(s), mimeType: "audio/pcm;rate=16000" } }); };
  src.connect(proc); proc.connect(inp.destination);
  live = { session, mic, inp, out, proc };
  $("orb").classList.add("live"); $("voice").textContent = "■ Stop"; $("voice").disabled = false;
}
function stopLive() {
  if (live) { try { live.proc.disconnect(); live.mic.getTracks().forEach(t => t.stop()); live.inp.close(); live.out.close(); live.session.close(); } catch {} }
  live = null; $("orb").classList.remove("live"); $("voice").textContent = "🎙 Talk live"; $("voice").disabled = false;
}
</script></body></html>
"""
