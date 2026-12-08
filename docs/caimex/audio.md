---
url: https://api.caimex.ai/media/audio.md
description: >-
  Text to speech, speech to text, voices and music generation through
  OpenAI-compatible audio endpoints.
---

# Audio

* To find audio models, call `GET /v1/models?kind=tts`, `?kind=stt` or `?kind=music`.
* Billing: speech is billed per character, transcription per minute of audio, and music per track.
* For live, two-way audio over WebSockets, see [Realtime](/media/realtime).

## Text to speech

`POST /v1/audio/speech` returns audio bytes.

```bash
curl https://api.caimex.ai/v1/audio/speech \
  -H "Authorization: Bearer $CAIMEX_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-4o-mini-tts",
    "voice": "alloy",
    "input": "Welcome to Caimex.",
    "response_format": "mp3"
  }' --output speech.mp3
```

| Field | Notes |
|---|---|
| `model` | Required. `auto-tts` picks a model and voice for you |
| `input` | Required. Each model has a maximum length |
| `voice` | Voice id. See `GET /v1/audio/voices?model=...` |
| `response_format` | Default `mp3`, passed to the provider. `mulaw_8k` returns 8 kHz G.711 µ-law (`audio/basic`) for telephony |
| `instructions` | Delivery directions such as tone or pace, for models that support them |
| `language` | Optional language hint |
| `stream` | Unset streams whenever the provider can. `false` waits for the whole file. `mulaw_8k` cannot be streamed |

The OpenAI SDKs work unchanged:

```python
with client.audio.speech.with_streaming_response.create(
    model="gpt-4o-mini-tts", voice="alloy", input="Hello from Caimex"
) as resp:
    resp.stream_to_file("hello.mp3")
```

`GET /v1/audio/voices?model=<id>` lists the voices for a model.

## Speech to text

`POST /v1/audio/transcriptions` takes a multipart form:

```bash
curl https://api.caimex.ai/v1/audio/transcriptions \
  -H "Authorization: Bearer $CAIMEX_API_KEY" \
  -F "model=gpt-4o-mini-transcribe" \
  -F "file=@meeting.mp3" \
  -F "language=en"
```

| Field | Notes |
|---|---|
| `model` | Required. `auto-stt` picks one for you |
| `file` | Required. Each model has a maximum size and duration |
| `language`, `prompt` | Optional |
| `mode` | Gemini transcription models only: `verbatim` or `smart` |

The response is always JSON: `{"model": "...", "text": "..."}`. Other response formats (`verbose_json`, `srt`, `vtt`) and timestamps are not supported.

## Music

`POST /v1/audio/music` generates a track:

```json
{
  "model": "lyria-3.5",
  "prompt": "Upbeat afrobeat instrumental with marimba and horns",
  "instrumental": true,
  "response_format": "mp3"
}
```

| Field | Notes |
|---|---|
| `model` | Defaults to `lyria-3.5` |
| `prompt` | Required, up to 8000 characters |
| `lyrics` | Optional, up to 8000 characters |
| `instrumental` | Default `false` |
| `images` | Up to 10 reference images, as base64 or data URLs |
| `response_format` | `mp3` (default) or `wav` |

The response is `{"created", "model", "data": [{"b64_json", "format", "content_type", "lyrics"}]}`. For interactive music you steer while it plays, see [Realtime](/media/realtime#live-music).

## Dubbing: `POST /v1/audio/dub`

Upload speech; get it back translated and spoken in another language. It runs
speech-to-text, translation and text-to-speech in one call.

```bash
curl https://api.caimex.ai/v1/audio/dub \
  -H "Authorization: Bearer $CAIMEX_API_KEY" \
  -F "file=@/path/to/audio.wav" \
  -F "target_language=Shona" \
  -F "translate_model=gpt-4o-mini" \
  -o dubbed.wav
```

| Field | Notes |
|---|---|
| `file` | Required. The audio to dub |
| `target_language` | Required. The language to dub into, by name: `Shona`, `Ndebele`, `French` |
| `translate_model` | Chat model that translates |
| `stt_model`, `tts_model`, `voice` | Optional overrides for the transcription and speech steps |

The translated text comes back in the `X-Dub-Translated-Text` header.

## Call analysis: `POST /v1/audio/call-analysis`

Upload a call recording; get a transcript, a summary and a quality score, checked
against your own criteria.

```bash
curl https://api.caimex.ai/v1/audio/call-analysis \
  -H "Authorization: Bearer $CAIMEX_API_KEY" \
  -F "file=@/path/to/call.wav" \
  -F 'criteria=["Greeted the customer","Confirmed the account number"]' \
  -F "analysis_model=gpt-4o-mini"
```

| Field | Notes |
|---|---|
| `file` | Required. The call recording |
| `analysis_model` | Chat model that writes the report |
| `criteria` | Optional JSON list of checks to score |
| `stt_model` | Optional transcription model |

The JSON result includes `summary` and `qa_overall`.
