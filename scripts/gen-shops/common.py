"""Shared helpers: key loading from backend/.env (never printed), HTTP calls."""
import base64
import json
import os
import pathlib
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
DATA = ROOT / "data" / "shops"
HERE = pathlib.Path(__file__).resolve().parent
CA = "/root/.ccr/ca-bundle.crt"


def load_env():
    env = {}
    p = ROOT / "backend" / ".env"
    if p.exists():
        for line in p.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"').strip("'")
    for k in ("CAIMEX_API_KEY", "CAIMEX_BASE_URL", "GEMINI_API_KEY"):
        if os.environ.get(k):
            env[k] = os.environ[k]
    env.setdefault("CAIMEX_BASE_URL", "https://api.caimex.ai/v1")
    return env


ENV = load_env()


def _ctx():
    import ssl
    if os.path.exists(CA):
        return ssl.create_default_context(cafile=CA)
    return ssl.create_default_context()


def post_json(url, payload, headers, timeout=180):
    data = json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"Content-Type": "application/json", **headers})
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_ctx()) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        body = e.read()[:500].decode("utf-8", "replace")
        raise RuntimeError(f"HTTP {e.code}: {body}") from None


def caimex(path, payload, timeout=180):
    return post_json(ENV["CAIMEX_BASE_URL"].rstrip("/") + path, payload,
                     {"Authorization": "Bearer " + ENV["CAIMEX_API_KEY"]}, timeout)


def chat(messages, models=("glm-5.3-flash", "deepseek-v4-flash"), json_mode=True, temperature=0.7):
    last = None
    for model in models:
        for attempt in range(3):
            try:
                payload = {"model": model, "messages": messages, "temperature": temperature}
                if json_mode:
                    payload["response_format"] = {"type": "json_object"}
                r = caimex("/chat/completions", payload, timeout=300)
                return r["choices"][0]["message"]["content"], model
            except Exception as e:  # noqa: BLE001
                last = e
                print(f"  chat {model} attempt {attempt+1} failed: {str(e)[:200]}")
                time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"all chat models failed: {last}")


def fetch_bytes(url, timeout=120):
    req = urllib.request.Request(url)
    with urllib.request.urlopen(req, timeout=timeout, context=_ctx()) as r:
        return r.read()


def image_caimex(prompt, size="1024x1280", model="flux-3-image-klein"):
    r = caimex("/images/generations", {"model": model, "prompt": prompt, "n": 1, "size": size}, timeout=300)
    d = r["data"][0]
    if d.get("b64_json"):
        return base64.b64decode(d["b64_json"])
    if d.get("url"):
        u = d["url"]
        if u.startswith("data:"):
            return base64.b64decode(u.split(",", 1)[1])
        return fetch_bytes(u)
    raise RuntimeError("no image in response: " + json.dumps(r)[:300])


def image_gemini(prompt, aspect="4:5", model="gemini-3.1-flash-image"):
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    payload = {"contents": [{"parts": [{"text": prompt}]}],
               "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": aspect}}}
    r = post_json(url, payload, {"x-goog-api-key": ENV["GEMINI_API_KEY"]}, timeout=300)
    for c in r.get("candidates", []):
        for p in c.get("content", {}).get("parts", []):
            inl = p.get("inlineData") or p.get("inline_data")
            if inl and inl.get("data"):
                return base64.b64decode(inl["data"])
    raise RuntimeError("no image in gemini response: " + json.dumps(r)[:300])
