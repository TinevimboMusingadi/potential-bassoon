# Living visuals handoff (PLAN-PRODUCT §3)

Branch: `worktree-agent-a6aa5fb4f21034123` (based on `claude/p-P01-P04-foundation` @ 539c8a0). Deps added: `three`, `@react-three/fiber`, `@types/three`.
Status: typecheck + lint green; final `npm run build` was running at handoff (an earlier build with the same structure passed; /lab first-load 195 kB, three.js lazy).
Screenshots: `/tmp/claude-0/s/605927526675/scratchpad/wave2/visuals/` (orb states, theatre frames dark 1440 / light 390, settle, walk, ghost, moments, reduced motion).

## APIs (import from `@/visuals` or subfolders)
- `<AgentOrb state? level? hue? palette? size? theme? forceCss? />`: state `idle|listening|thinking|speaking|success|error`; level is a number or a `{current}` ref (smoothed α≈0.2). Lazy WebGL shader (`visuals/orb/OrbGL.tsx`). Falls back to the CSS `<Orb>` when there's no WebGL, prefers-reduced-motion, or lowData. Palettes: `GLOW`, `YOU`, `paletteFromHue(hex)`.
- `useAudioLevelRef(stream|audioEl|null)` gives a ref (use it for the orb). `useAudioLevel(...)` gives a number at about 30 fps. Also `requestMic()` and `stopStream()`.
- `<NegotiationTheatre negotiation moves activeSeq? speaking? level? rules? status='live'|'settled'|'walked' onSettledAnimationDone? theme? />`: takes the events.md shapes. Below 640 px it uses a vertical layout. `useNegotiationReplay(steps)` replays a scripted negotiation (see `app/lab/script.ts`).
- Ghost: mount `<GhostCursorLayer navigate={(p)=>router.push(p)} onAction? />` once. Then `await ghost.run(UiAction[])`. Runs are queued. Stop with `ghost.cancel()`. `useGhostStatus()` gives `{running, paused, say}`. Real input pauses it for 2 s.
- Moments: `<Odometer value/>`, `<CountUp value start/>`, `<Burst trigger/>`, `<TokenFlight from to amount trigger onArrive/>` (from/to are data-agent-ids, elements or refs), `<SealCheck sealed label>{qr}</SealCheck>`.
- `/lab` is the playground and QA surface for all of the above.

## Notes / left
- The deal script adds one buyer OFFER 320 between COUNTER 330 and ACCEPT 320, so the dialogue reads naturally.
- In r3f the material must be built with `new ShaderMaterial` (passing JSX `uniforms` copied them; already fixed).
- Not done: sound ticks, and wiring into real pages (AgentDock and the stage), which other lanes own.
