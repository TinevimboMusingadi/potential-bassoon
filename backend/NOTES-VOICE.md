# VOICE: frontend integration recipe (for Lane P)

Live voice for the concierge is **Gemini Live, direct from the browser** (D-025), with an **ephemeral token** minted by our backend. Chat and live voice share **one conversation, one tool set and one thread**.

Code: `backend/app/voice/{live.py,tts.py,router.py,check_live.py}`. Tests: `backend/tests/test_voice_live.py`.

## Endpoints

| Endpoint | Auth | Body → Response |
|---|---|---|
| `POST /agent/live-token` | Bearer | `{conversation_id?, page?, voice?}` → see below |
| `POST /agent/live/tool` | Bearer | `{conversation_id, call_id, name, args}` → `{call_id, name, result}` (always 200; errors are `result.error`) |
| `POST /agent/live/transcript` | Bearer | `{conversation_id, role:"user"\|"agent", text, final?=true, device?="phone"}` → `{message_id}` (`null` if empty or non-final) |
| `POST /agent/tts` | Bearer | `{text, voice_id}` → `audio/mpeg` bytes, header `X-Audio-Url: /agent/audio/<sha1>.mp3` |
| `GET /agent/audio/<sha1>.mp3` | public | cached mp3, 404 if missing (this is what `negotiation.move.audio_url` points at) |
| `POST /agent/stt` | Bearer | multipart `file` (+ optional `language`) → `{text}` (Tier B push-to-talk fallback) |

### `/agent/live-token` response (provider `gemini`)
```json
{
  "provider": "gemini",
  "token": "auth_tokens/…",            // ephemeral: 1 use, new session within 2 min, valid 30 min
  "model": "gemini-3.1-flash-live-preview",
  "expires_at": "2026-12-08T18:00:00Z",
  "conversation_id": "c_…",           // the SAME thread chat uses; reused if you omit it
  "voice": "Puck",                     // Puck | Charon | Kore | Fenrir | Aoede | Leda | Orus | Zephyr
  "system_instruction": "…",           // persona + shared context (wallet, memory, recent chat+voice turns, page)
  "config": {                          // camelCase LiveConnectConfig: pass AS-IS to ai.live.connect
    "responseModalities": ["AUDIO"],
    "systemInstruction": "…",
    "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": "Puck"}}},
    "inputAudioTranscription": {}, "outputAudioTranscription": {},
    "tools": [{"functionDeclarations": [ … same tools as chat … ]}]
  }
}
```
The model and config are **locked into the token** server-side, so the client can't change the prompt or tools. Pass `config` anyway (the SDK needs it to set up its own parsing).

If `VOICE_LIVE_PROVIDER=caimex`, or Gemini token minting fails, you get the fallback instead:
`{provider:"caimex", url:"wss://api.caimex.ai/v1/live/simple?provider=gemini&language=en", ticket, expires_in:60, conversation_id, config:{instructions}}`.
Open the socket, send `{"type":"auth","ticket":…,"instructions":config.instructions}` as the first frame, and stream 24 kHz PCM16 base64 `{"type":"audio","data":…}`. **There are no tools on this path.** You still POST transcripts (from its `transcript` frames with `text`). A 503 `live_unavailable` means you should use push-to-talk: record, send to `/agent/stt`, then `/agent/turn`.

## Browser recipe (`@google/genai`)

```ts
import { GoogleGenAI, Modality } from "@google/genai";

const api = (path: string, body: unknown) =>
  fetch(`${API}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
                           body: JSON.stringify(body) }).then(r => r.json());

const t = await api("/agent/live-token", { conversation_id: convId, page: location.pathname });
if (t.provider !== "gemini") return startCaimexFallback(t);

const ai = new GoogleGenAI({ apiKey: t.token, httpOptions: { apiVersion: "v1alpha" } });   // v1alpha is required for ephemeral tokens

let userText = "", agentText = "";
const flush = async () => {                                   // one finished turn → chat thread (message.user / message.done)
  if (userText.trim())  await api("/agent/live/transcript", { conversation_id: t.conversation_id, role: "user",  text: userText,  device: "phone" });
  if (agentText.trim()) await api("/agent/live/transcript", { conversation_id: t.conversation_id, role: "agent", text: agentText });
  userText = agentText = "";
};

const session = await ai.live.connect({
  model: t.model,
  config: t.config,
  callbacks: {
    onopen: () => startMic(),
    onmessage: async (msg) => {
      // 1) tool calls: run the SAME server tools chat uses; the server emits ui.action / search.results itself
      if (msg.toolCall) {
        const functionResponses = await Promise.all(msg.toolCall.functionCalls.map(async (fc) => {
          const r = await api("/agent/live/tool", { conversation_id: t.conversation_id, call_id: fc.id, name: fc.name, args: fc.args ?? {} });
          return { id: fc.id, name: fc.name, response: r.result };
        }));
        session.sendToolResponse({ functionResponses });
        return;
      }
      const sc = msg.serverContent;
      if (!sc) return;
      // 2) transcripts arrive in fragments: accumulate, then post on turnComplete
      if (sc.inputTranscription?.text)  userText  += sc.inputTranscription.text;
      if (sc.outputTranscription?.text) agentText += sc.outputTranscription.text;
      // 3) audio out: base64 PCM16 mono 24 kHz
      for (const p of sc.modelTurn?.parts ?? []) if (p.inlineData?.data) playPcm24k(p.inlineData.data);
      if (sc.interrupted) stopPlayback();                      // the user barged in
      if (sc.turnComplete) flush();
    },
    onerror: (e) => console.warn("live error", e),
    onclose: () => { stopMic(); flush(); },
  },
});

// 4) audio in: mono PCM16 at 16 kHz, base64, ~20–40 ms chunks (AudioWorklet → Int16 → base64)
function onMicChunk(b64: string) {
  session.sendRealtimeInput({ audio: { data: b64, mimeType: "audio/pcm;rate=16000" } });
}
// Typed text in the same live session (optional):
//   session.sendClientContent({ turns: [{ role: "user", parts: [{ text }] }], turnComplete: true });
```

Notes:
- **Audio formats.** The mic goes in as 16 kHz PCM16 mono (`audio/pcm;rate=16000`). If your AudioContext runs at 48 kHz, downsample. Audio comes out as 24 kHz PCM16 mono: play it with an `AudioContext({sampleRate: 24000})` and a queue of `AudioBufferSourceNode`s.
- **Tokens are single-use** (`uses: 1`), and a session must start within **2 minutes** of minting. To reconnect after a drop or for a new session, call `/agent/live-token` again with the same `conversation_id`. The new token's prompt then includes the turns you just posted, so context carries over.
- **Don't render live transcripts locally *and* from events twice.** The server echoes every posted turn as `message.user` / `message.done` with `mode:"live"`. Show the partial text locally while the user is speaking, then let the event replace it (match on `message_id` from the POST response).
- The browser JS SDK passes the ephemeral token as `?access_token=` on the WebSocket URL. That is fine in the browser. (The *sandbox* proxy only breaks `?key=`; server code always uses headers.)

## Shop agents (Caimex TTS)
- `negotiation.move` gains `audio_url` (`/agent/audio/<sha1>.mp3`, prefix it with `NEXT_PUBLIC_API_URL`). Play it, then send `{"type":"tts.done","negotiation_id","seq"}` on the WS.
- Ad-hoc lines: `POST /agent/tts {text, voice_id}` with a shop's `agent_voice_id` (alloy, ash, coral, echo, fable, onyx, nova, sage, shimmer). Unknown voices fall back to `alloy`.
- Server API for AGENTS: `await app.voice.tts.synthesize_to_url(text, voice, key=None) -> "/agent/audio/<hash>.mp3"`. The result is cached on disk under `BLOB_DIR/audio/`. `key` is optional: the speaking agent's own Caimex key (`sk-…`), and anything else is ignored. Synthesis goes through `app.services.caimex.llm.tts` / `llm.stt` (fuel accounting), with a direct Caimex HTTP fallback if they fail. An explicit `sk-` key skips `llm.tts` and calls Caimex directly with that key.

## Verified live (2026-12-08)
- `python -m app.voice.check_live --api http://localhost:8031` minted a token via the endpoint, connected to `gemini-3.1-flash-live-preview` with the ephemeral token (v1alpha), and got audio plus the transcript "Hello there, happy to help! What are we shopping for today?". The transcripts were posted, and `message.user` / `message.done` (mode `live`) showed up in `/events`.
- With a locked config that included a `search_catalog` declaration, Gemini emitted a proper `toolCall` (`search_catalog({query:"navy suit"})`).
- `POST /agent/tts` with voice `onyx` returned 70 KB of MPEG layer III (24 kHz mono). `GET /agent/audio/<hash>.mp3` served it from the cache. `/agent/stt` transcribed it back correctly. This was re-checked after `llm.py` landed: `llm.tts` and `llm.stt` round-trip fine.
- `POST {caimex}/v1/live/ticket` returned `{ticket, expires_in:60}`, so the fallback works.

## Known gaps
- **The tool registry was empty at the time of writing.** The AGENTS team hasn't registered handlers yet. `tool_declarations()` imports `app.agents.handlers` (or `app.agents.concierge`) on demand. Until then, Gemini gets no tools and may *say* it searched. Re-run `check_live --api … --prompt "Find me a navy suit"` once tools land.
- **Shared context.** If `app.agents.prompts.build_shared_context(user_id, conversation_id)` exists, it is used (sync or async, returning a string). Otherwise a voice fallback is used: name, wallet, memory facts, shops, the current page, and the last 12 messages.
- The live session's context is a snapshot taken at mint time. Chat turns typed *during* a live session don't reach Gemini until the next token. (Possible fix: the client calls `sendClientContent` with a short "[chat] …" note when a `message.done` with mode `chat` arrives.)
- Gemini Live usage is not metered against agent fuel, because it runs on a direct Google key. TTS/STT go through `llm.py` and are metered there.
- The Caimex fallback has no tool calling, so the screen won't follow on that path.
