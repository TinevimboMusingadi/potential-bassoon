"""Prove Gemini Live works end to end with an EPHEMERAL token (the same path the browser takes).

    cd backend
    .venv/bin/python -m app.voice.check_live                          # mint in-process
    .venv/bin/python -m app.voice.check_live --api http://localhost:8031   # mint via POST /agent/live-token
    .venv/bin/python -m app.voice.check_live --api ... --prompt "Find me a navy suit"   # exercises tool calls

Sends a text turn, prints the output audio transcript, answers any toolCall via /agent/live/tool (api mode),
and posts both transcripts to /agent/live/transcript (api mode). Never prints secrets.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import warnings

import httpx
from google import genai
from google.genai import types

warnings.filterwarnings("ignore")


async def mint_via_api(api: str, phone: str, pin: str) -> tuple[dict, dict]:
    async with httpx.AsyncClient(base_url=api, timeout=30) as c:
        tok = (await c.post("/auth/login", json={"phone": phone, "pin": pin})).json()["token"]
        h = {"Authorization": f"Bearer {tok}"}
        r = await c.post("/agent/live-token", json={"page": "/"}, headers=h)
        r.raise_for_status()
        return r.json(), h


async def mint_in_process() -> dict:
    from app.voice import live

    model = live.settings.model_live
    cfg = live.live_config(live.system_instruction("User: Tine. Wallet: 5000 AIT available."), live.tool_declarations(), live.DEFAULT_VOICE)
    token, exp = await live.mint_gemini_token(model, cfg)
    return {"provider": "gemini", "token": token, "model": model, "expires_at": exp, "config": cfg, "conversation_id": None}


async def run(args) -> int:
    if args.api:
        d, h = await mint_via_api(args.api, args.phone, args.pin)
    else:
        d, h = await mint_in_process(), None
    print(f"provider={d['provider']} model={d.get('model')} conversation={d.get('conversation_id')} "
          f"token={'yes' if d.get('token') else 'no'} tools={len((d['config'].get('tools') or [{}])[0].get('functionDeclarations', []))}")
    if d["provider"] != "gemini":
        print("not gemini; nothing to check")
        return 1
    client = genai.Client(api_key=d["token"], http_options={"api_version": "v1alpha"})
    out_text, in_text = [], []
    api = httpx.AsyncClient(base_url=args.api, timeout=30) if args.api else None
    async with client.aio.live.connect(model=d["model"], config=d["config"]) as session:
        print("connected to Gemini Live")
        await session.send_client_content(turns={"role": "user", "parts": [{"text": args.prompt}]}, turn_complete=True)
        audio_bytes = 0
        async for msg in session.receive():
            if msg.tool_call:
                responses = []
                for fc in msg.tool_call.function_calls:
                    print(f"toolCall {fc.name}({json.dumps(fc.args)})")
                    if api:
                        r = await api.post("/agent/live/tool", headers=h, json={"conversation_id": d["conversation_id"], "call_id": fc.id,
                                                                                "name": fc.name, "args": fc.args or {}})
                        result = r.json().get("result", {})
                    else:
                        result = {"error": "no server in in-process mode"}
                    print(f"  → {json.dumps(result)[:200]}")
                    responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response=result))
                await session.send_tool_response(function_responses=responses)
                continue
            sc = msg.server_content
            if not sc:
                continue
            if sc.model_turn:
                for p in sc.model_turn.parts or []:
                    if p.inline_data and p.inline_data.data:
                        audio_bytes += len(p.inline_data.data)
            if sc.input_transcription and sc.input_transcription.text:
                in_text.append(sc.input_transcription.text)
            if sc.output_transcription and sc.output_transcription.text:
                out_text.append(sc.output_transcription.text)
            if sc.turn_complete:
                break
    said = "".join(out_text).strip()
    print(f"audio received: {audio_bytes} bytes (24 kHz PCM16)")
    print(f"Gemini said: {said!r}")
    if api:
        for role, text in (("user", args.prompt), ("agent", said)):
            r = await api.post("/agent/live/transcript", headers=h, json={"conversation_id": d["conversation_id"], "role": role, "text": text})
            print(f"transcript {role} → {r.json()}")
        await api.aclose()
    return 0 if (said or audio_bytes) else 2


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--api", default="", help="backend base URL; omit to mint in-process")
    p.add_argument("--phone", default="+263771000001")
    p.add_argument("--pin", default="1234")
    p.add_argument("--prompt", default="Say hello in 5 words")
    raise SystemExit(asyncio.run(run(p.parse_args())))


if __name__ == "__main__":
    main()
