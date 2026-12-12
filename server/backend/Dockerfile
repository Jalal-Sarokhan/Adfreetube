FROM denoland/deno:bin AS deno
FROM python:3.12-slim
COPY --from=deno /deno /usr/local/bin/deno
RUN pip install --no-cache-dir -U "yt-dlp[default]" aiohttp
WORKDIR /app
COPY server.py /app/server.py
CMD ["sh", "-c", "pip install -q -U --root-user-action=ignore \"yt-dlp[default]\" || true; exec python -u server.py"]
