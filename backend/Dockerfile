# MusikaAI API. Build from the REPO ROOT (so the image can include data/shops for seeding):
#   docker build -f backend/Dockerfile -t musika-api .
#   docker run --rm -p 8000:8000 --env-file backend/.env musika-api
# Render builds it the same way (render.yaml: dockerContext ".", dockerfilePath ./backend/Dockerfile).
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DATA_DIR=/app/data/shops \
    BLOB_DIR=/var/data/blobs \
    PORT=8000

WORKDIR /app

# Dependencies first (cached layer).
COPY backend/requirements.txt ./requirements.txt
RUN pip install -r requirements.txt

# Only what the server needs: the app and the seed data. Never .env, .venv, *.db.
COPY backend/app ./app
COPY data/shops ./data/shops

RUN useradd --create-home --uid 10001 app \
    && mkdir -p /var/data/blobs \
    && chown -R app:app /app /var/data

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD python -c "import os,urllib.request;urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\",\"8000\")}/health',timeout=4)" || exit 1

# Starts as root only to make sure the (Render persistent) disk is writable by `app`, then drops
# privileges with setpriv (HOME must point at /home/app: asyncpg reads ~/.postgresql/* and /root is
# unreadable for `app`, which crashes startup with PermissionError). One worker: the WS hub and the ledger lock are in-process.
CMD ["sh", "-c", "mkdir -p \"$BLOB_DIR\" && chown -R app:app \"$BLOB_DIR\" 2>/dev/null; HOME=/home/app exec setpriv --reuid=app --regid=app --init-groups uvicorn app.main:app --host 0.0.0.0 --port \"${PORT:-8000}\" --workers 1 --proxy-headers --forwarded-allow-ips='*'"]
