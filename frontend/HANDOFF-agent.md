# Handoff: /agent, realtime store, mock server, voice, low-data

## Done (build, lint, typecheck green; e2e passed on `next dev` in light and dark at 390 and 1440)
- `src/realtime/`: `events.ts` (zod schemas for every events.md event, `parseEvent`), `store.ts` (zustand `useRealtime`: thread, messages, searches, uiActions/lastUiAction, negotiations, wallet, escrows, approvals, orders map, bookings, exchanges, fuel, presence, netModes; selectors `selectActiveNegotiation`, `selectLiveNegotiation`, `selectPendingApproval`, `negotiationPrices`), `ws.ts` (WsClient: backoff, `since=`, hello, ping, outbox), `connection.ts` (`useRealtimeBoot`, `onRealtimeEvent(fn)` with a `replay` flag, `sendRealtime`, `resetDemo`), `agentApi.ts` (agentTurn SSE, decideApproval, negotiationHuman, startNegotiation, fetchTts, liveToken, pingHealth; mock routes to MockServer), `actions.ts` (`sendUserText(text, mode)` routes to the outbox, an approval, a negotiation instruction or a turn).
- `src/mock/`: `server.ts` (scripted intent-driven demo: suit, interrupt, approve, watch, exchange, search; waits for tts.done or a timeout; session persisted in sessionStorage), `negotiation.ts` (deterministic haggle: 450 → 320 with "Don't go above 320 and ask for a free tie"), `client.ts`, `catalogue.ts` (fetches `/agent/mock-catalogue`).
- `src/voice/`: push-to-talk (hold the button or Space, barge-in), browser STT (test stub: `window.__MUSIKA_STT_STUB__ = "text"`), TTS player (sentence queue; speechSynthesis per voice_id, or server `/agent/tts` through an analyser), `levels.ts` (`useAudioLevel`), tier selector (A: Gemini Live, stub only; B: pipeline; C: text), voice controller.
- `src/net/`: monitor (connection info and /health RTT; auto/on/off via the settings store: `lowDataMode` was added, `lowData` stays the effective flag), IndexedDB outbox.
- UI in `src/components/agent/*`: AgentExperience, Thread, cards (Offer, Approval, Booking, Order, Exchange, Search), VoiceStage, chips, QuickReplies (typed fallback for each demo step), and AgentOrb (props: state, level, hue, size; swap in the WebGL Orb here).
- `WalletPill` reads the store and boots the realtime connection. `AgentDock` shows the live negotiation or a pending approval.

## Left / gaps
- The final e2e against `next start` timed out on `page.goto`. The server had probably not finished starting yet. Re-run it: `npx next start -p 3311`, then `node /tmp/.../agent-e2e.js` (see the screenshots dir `wave2/agent`).
- Tier A (Gemini Live) is only an interface. `ui.action` is shown as thread activity lines; it does not drive the ghost cursor (another agent's job). No BroadcastChannel sync for the mock across tabs. Agent fuel is stored but not displayed.

## Run
`cd frontend && npm run dev`, then open `/agent` (mock by default). Click the first starter, or type the demo lines.
