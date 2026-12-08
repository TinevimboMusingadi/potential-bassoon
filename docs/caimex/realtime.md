---
url: https://api.caimex.ai/media/realtime.md
description: >-
  WebSocket APIs for live voice conversations, live translation, live
  transcription, streamed speech, interactive music, and the Responses API.
---

# Realtime

Caimex has several WebSocket endpoints. Each URL is the HTTPS base URL with `wss://` in place of `https://`:

| Socket | What it does |
|---|---|
| `/v1/live/simple` | A two-way voice conversation (speech in, speech out) with a live transcript of both sides. It also does live translation |
| `/v1/audio/transcriptions/live` | Streams microphone audio in and returns transcript lines |
| `/v1/audio/speech/live` | Streams text in and returns audio one sentence at a time |
| `/v1/music/live` | Interactive music you steer while it plays |
| `/v1/responses` | The OpenAI Responses API over a WebSocket (OpenAI models only) |

There is no `/v1/realtime` pass-through for the OpenAI Realtime protocol. Use `/v1/live/simple` instead.

## Authenticating a socket

**From a browser**, use a ticket. Credentials in a URL end up in proxy logs, and browsers can't set headers on a handshake.

1. From your backend, call `POST /v1/live/ticket` with your API key. It returns `{"ticket": "...", "expires_in": 60}`.
2. Open the socket. Within 10 seconds, send this as the first frame:

```json
{"type": "auth", "ticket": "<ticket>"}
```

A ticket works once only and expires after 60 seconds.

**From a server**, you can skip the ticket and add `?api_key=sk-or-...` to the URL. The `/v1/responses` socket also accepts the usual `Authorization` header.

A refused session gets an error frame and then closes with code `1008`:

```json
{"type": "error", "status": 401, "error": {"code": "auth_error", "message": "..."}}
```

## Voice conversations: `/v1/live/simple`

```text
https://api.caimex.ai/v1/live/simple?provider=openai&language=en      (use wss://)
```

| Query parameter | Notes |
|---|---|
| `provider` | `openai` (default), `gemini` or `local` |
| `model` | Optional. The default depends on the provider. `gpt-realtime-translate` and `gpt-live-1` change what the session does: see below |
| `voice` | Depends on the provider. `GET /v1/live/voices` lists them. An unknown voice falls back to the provider's default |
| `language` | Default `en` |
| `translate_to` | A BCP-47 language code. Turns the session into live translation: on Gemini's live-translate model by default, or on OpenAI with `model=gpt-realtime-translate` |
| `echo` | Gemini translation only. `0` drops speech that is already in the target language instead of passing it through. Default `1` |
| `grounding` | `1` turns on web search: Google Search grounding on Gemini (sources arrive as `sources` frames), web search for the reasoning model on `gpt-live-1` |
| `backend_model` | `gpt-live-1` only. The OpenAI chat model it hands its reasoning to. Default `gpt-5.6-luna` |
| `instructions` | The system prompt, for a server that puts its key in the URL. With a ticket, send it in the auth frame instead |
| `silence_ms`, `prefix_padding_ms`, `vad_threshold` | Tune when a turn is considered finished |

The first frame (the `auth` frame) can also carry:

* `"instructions"`: a system prompt. It wins over `?instructions=`.
* `"assistant_id"`: speak as one of your Caimex agents, using its prompt. The agent must be active and in your workspace.

These are read only on the ticket path. A server that authenticates with `?api_key=` sends no auth frame, so it passes the prompt as `?instructions=` (URL-encoded) or names the agent with `?assistant_id=`.

**Audio:** mono PCM-16 at **24 kHz**, base64-encoded, in both directions. If a session connects and then hears nothing, the sample rate is usually wrong.

| Direction | Frames |
|---|---|
| Client to server | `{"type": "audio", "data": "<base64>"}`, `{"type": "end_session"}` |
| Server to client | `session_started`, `audio`, `transcript`, `status` (`listening`, `thinking`, `idle`, `calling_tool`), `response_done`, `sources`, `error` |

A `transcript` frame has a `role` and either:

* `delta`: append it exactly as received. The leading spaces are the word separators.
* `text`: a final line that replaces the deltas for that turn.

Sessions are billed from the provider's per-turn usage, at the model's realtime price.

### Live translation

`translate_to=<code>` makes the session a translator: you speak, and it answers with the same words spoken in the target language, plus both transcripts. The assistant transcript is the translation.

| Translator | How to ask | Languages | Billed |
|---|---|---|---|
| Gemini live-translate (default) | `translate_to=fr` | 70+ | Per audio token, like any live model |
| OpenAI `gpt-realtime-translate` | `model=gpt-realtime-translate&translate_to=fr` | Speaks 13: `de`, `en`, `es`, `fr`, `hi`, `id`, `it`, `ja`, `ko`, `pt`, `ru`, `vi`, `zh` (a region such as `pt-BR` is sent as `pt`) | Per minute of audio in |

`gpt-realtime-translate` only translates: a session without `translate_to`, or with a language it cannot speak, is refused with an error frame. `echo` does not apply to it.

### GPT-Live: `model=gpt-live-1`

OpenAI's full-duplex voice. It listens and speaks at the same time, with no turns, and hands its thinking to an OpenAI chat model you pick with `backend_model` (default `gpt-5.6-luna`; it must be an OpenAI model). `grounding=1` lets that model search the web.

It is billed for the seconds the session is open, plus the reasoning model's tokens and any searches, at their own prices.

```text
https://api.caimex.ai/v1/live/simple?provider=openai&model=gpt-live-1&backend_model=gpt-5.6-luna&grounding=1   (use wss://)
```

```python
# pip install websockets sounddevice numpy
import asyncio, base64, json, os
import sounddevice as sd, websockets

RATE, BLOCK = 24000, 2400  # 100 ms frames, mono PCM-16 both directions
URL = ("https://api.caimex.ai/v1/live/simple".replace("https://", "wss://")
       + "?provider=openai&language=en&api_key=" + os.environ["CAIMEX_API_KEY"])

async def main():
    async with websockets.connect(URL, max_size=None) as ws:
        mic = sd.RawInputStream(samplerate=RATE, blocksize=BLOCK, channels=1, dtype="int16")
        speaker = sd.RawOutputStream(samplerate=RATE, channels=1, dtype="int16")
        mic.start(); speaker.start()

        async def send_mic():
            while True:
                frame, _ = await asyncio.to_thread(mic.read, BLOCK)
                await ws.send(json.dumps({"type": "audio", "data": base64.b64encode(bytes(frame)).decode()}))

        async def receive():
            async for raw in ws:
                msg = json.loads(raw)
                if msg["type"] == "audio":
                    speaker.write(base64.b64decode(msg["data"]))
                elif msg["type"] == "transcript":
                    print(msg.get("delta") or msg.get("text") or "", end="", flush=True)
                elif msg["type"] == "response_done":
                    print()

        try:
            await asyncio.gather(send_mic(), receive())
        finally:
            await ws.send(json.dumps({"type": "end_session"}))

asyncio.run(main())
```

## Live transcription: `/v1/audio/transcriptions/live`

| Query parameter | Notes |
|---|---|
| `model` | Required. Any transcription model |
| `language` | Default `en` |
| `prompt` | Optional |
| `window_seconds` | 1 to 10, default 1. Longer windows cut fewer words; shorter ones return lines faster. 3 works well for dictation |

* **Send** `{"type": "audio", "data": "<base64>"}`: 24 kHz mono PCM-16, in chunks of any size.
* **Receive** `{"type": "transcript", "text": "...", "is_final": true}` for each window.
* `{"type": "flush"}` transcribes whatever is buffered right now. Send it at a natural pause.
* `{"type": "end"}` flushes, then closes the socket.

## Streamed speech: `/v1/audio/speech/live`

| Query parameter | Notes |
|---|---|
| `model` | Required. Any text-to-speech model |
| `voice`, `language` | Optional |
| `response_format` | `mp3` (default), `wav`, `pcm`, `opus`, `aac`, `flac` |
| `instructions` | Still read, for older clients. Send the style prompt in a frame instead, so it stays out of URLs and proxy logs |

The style prompt (how the voice should sound, for models that take one) goes in a frame:

* With a ticket, put it in the auth frame: `{"type": "auth", "ticket": "...", "instructions": "Warm and unhurried."}`.

* With `?api_key=`, send `{"type": "config", "instructions": "..."}` before the first `text` frame. Sent later, it is refused with an `error` frame and the voice does not change.

* A frame's prompt wins over `?instructions=`.

* **Send** `{"type": "text", "text": "..."}` as often as you like. One frame per token batch from an LLM stream is fine.

* The socket splits the text at sentence boundaries and speaks each sentence as soon as it is complete.

* Each sentence comes back as `audio` frames that share a `segment` number, followed by `{"type": "segment_done", "segment": n}`. Join a segment's chunks to get a playable file.

* `{"type": "flush"}` speaks whatever text is buffered.

* `{"type": "end"}` closes the socket with `{"type": "session_ended", "characters": N, "segments": M}`.

Live transcription and streamed speech are billed at the same rates as the REST endpoints, when the session ends.

## Live music: `/v1/music/live`

| Direction | Frames |
|---|---|
| Client to server | `{"type": "prompts", "prompts": [{"text": "warm lo-fi", "weight": 1.0}]}`. `{"type": "config", ...}` with any of `bpm`, `temperature`, `guidance`, `density`, `brightness`, `scale`, `mute_bass`, `mute_drums`, `only_bass_and_drums`, `seed`, `top_k`. Then `play`, `pause`, `stop`, `reset_context`, `end_session` |
| Server to client | `session_started`, `status`, `audio` (PCM-16, 48 kHz, stereo), `prompt_filtered`, `error` |

Live music is billed per minute.

## Responses over WebSocket: `/v1/responses`

The socket relays OpenAI's Responses WebSocket protocol. Send `response.create` events. Each event's model is checked against your key's model access and the workspace data policy. Only OpenAI models are available on this socket. Add the optional `?conversation_id=` to continue an existing thread.
