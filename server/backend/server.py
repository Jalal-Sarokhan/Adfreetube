"""AdFreeTube home backend.

Small Piped-compatible API on top of yt-dlp, plus a streaming proxy.
YouTube stream URLs are bound to the IP that requested them (this PC), so the
phone/PC browser never talks to googlevideo directly: all media goes through /vp.

Endpoints (subset of the Piped API the web app uses):
  GET /trending?region=XX        -> [item]
  GET /search?q=...&filter=...   -> {"items": [item]}
  GET /streams/<id>              -> {title, uploader, ..., audioStreams, videoStreams, relatedStreams}
  GET /vp?id=<id>&itag=<itag>    -> proxied media bytes (Range supported)
  GET /health                    -> "ok"
"""
import asyncio
import os
import time
from concurrent.futures import ThreadPoolExecutor

import aiohttp
from aiohttp import web
from yarl import URL
import yt_dlp

PORT = int(os.environ.get("PORT", "8080"))
HOME_PLAYLIST = os.environ.get(
    "HOME_PLAYLIST",
    "https://www.youtube.com/playlist?list=PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i",
)
MAX_VIDEO_HEIGHT = 720
STREAM_TTL = 3 * 3600      # googlevideo URLs live ~6h; refresh well before
LIST_TTL = 20 * 60

pool = ThreadPoolExecutor(max_workers=6)
cache: dict[str, tuple[float, object]] = {}
inflight: dict[str, asyncio.Future] = {}


def cache_get(key, ttl):
    hit = cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    return None


async def cached(key, ttl, fn, *args):
    """Run a blocking yt-dlp call in a thread, cached and de-duplicated."""
    val = cache_get(key, ttl)
    if val is not None:
        return val
    if key in inflight:
        return await asyncio.shield(inflight[key])
    fut = asyncio.get_running_loop().run_in_executor(pool, fn, *args)
    inflight[key] = fut
    try:
        val = await fut
        cache[key] = (time.time(), val)
        return val
    finally:
        inflight.pop(key, None)


# ---------------------------------------------------------------- yt-dlp ---
BASE_OPTS = {"quiet": True, "no_warnings": True, "skip_download": True}


def _flat(url, limit):
    opts = {**BASE_OPTS, "extract_flat": "in_playlist", "playlistend": limit}
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)
    return [to_item(e) for e in (info.get("entries") or [])
            if e and len(e.get("id") or "") == 11 and e.get("ie_key") in (None, "Youtube")]  # nur Videos


def _video(vid):
    with yt_dlp.YoutubeDL(BASE_OPTS) as ydl:
        return ydl.extract_info("https://www.youtube.com/watch?v=" + vid, download=False)


def thumb(vid):
    return f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"


def to_item(e):
    vid = e["id"]
    live = e.get("live_status") == "is_live"
    return {
        "url": "/watch?v=" + vid,
        "type": "stream",
        "title": e.get("title") or "",
        "thumbnail": thumb(vid),
        "uploaderName": e.get("channel") or e.get("uploader") or "",
        "views": e.get("view_count") or 0,
        "duration": -1 if live else int(e.get("duration") or 0),
        "uploadedDate": "",
    }


# ---------------------------------------------------------------- formats ---
def pick_formats(info):
    fmts = [f for f in info.get("formats") or []
            if f.get("url") and str(f.get("protocol", "")).startswith("http")]
    audio = [f for f in fmts if f.get("vcodec") == "none" and f.get("ext") == "m4a"]
    audio.sort(key=lambda f: f.get("abr") or f.get("tbr") or 0, reverse=True)
    video = [f for f in fmts if f.get("acodec") == "none" and f.get("ext") == "mp4"
             and str(f.get("vcodec", "")).startswith("avc1")
             and (f.get("height") or 0) <= MAX_VIDEO_HEIGHT]
    video.sort(key=lambda f: f.get("height") or 0, reverse=True)
    muxed = [f for f in fmts if f.get("format_id") == "18"]
    return audio, video, muxed


def stream_response(vid, info, related):
    audio, video, muxed = pick_formats(info)
    vp = lambda f: f"/vp?id={vid}&itag={f['format_id']}"
    return {
        "title": info.get("title") or "",
        "uploader": info.get("channel") or info.get("uploader") or "",
        "views": info.get("view_count") or 0,
        "duration": int(info.get("duration") or 0),
        "thumbnailUrl": thumb(vid),
        "livestream": info.get("live_status") == "is_live",
        "hls": None,
        "audioStreams": [{
            "url": vp(f), "mimeType": "audio/mp4", "format": "M4A",
            "codec": f.get("acodec"), "bitrate": int((f.get("abr") or f.get("tbr") or 0) * 1000),
        } for f in audio[:2]],
        "videoStreams": [{
            "url": vp(f), "mimeType": "video/mp4", "format": "MPEG_4",
            "codec": f.get("vcodec"), "height": f.get("height"),
            "quality": f"{f.get('height')}p", "videoOnly": True,
        } for f in video[:3]] + [{
            "url": vp(f), "mimeType": "video/mp4", "format": "MPEG_4",
            "codec": f.get("vcodec"), "height": f.get("height"),
            "quality": f"{f.get('height')}p", "videoOnly": False,
        } for f in muxed],
        "relatedStreams": related,
        "readyAt": max((f.get("available_at") or 0) for f in audio[:1] + video[:1] + muxed) if (audio or video or muxed) else 0,
    }


# ---------------------------------------------------------------- prefetch ---
prefetch_sem = asyncio.Semaphore(2)
PREFETCH_N = 4


def prefetch(ids):
    """Extract a few likely-next videos in the background, so their ~30s unlock
    delay has passed by the time the user taps them."""
    async def one(vid):
        async with prefetch_sem:
            try:
                await cached("v:" + vid, STREAM_TTL, _video, vid)
            except Exception:  # noqa: BLE001
                cache.pop("v:" + vid, None)
    for vid in ids:
        if cache_get("v:" + vid, STREAM_TTL) is None and "v:" + vid not in inflight:
            asyncio.get_running_loop().create_task(one(vid))


def ids_of(items, n=PREFETCH_N):
    return [i["url"].split("v=")[-1] for i in items[:n]]


# ---------------------------------------------------------------- handlers ---
CORS = {"Access-Control-Allow-Origin": "*"}


def jerr(msg, status=500):
    return web.json_response({"error": msg}, status=status, headers=CORS)


async def h_trending(req):
    try:
        items = await cached("home", LIST_TTL, _flat, HOME_PLAYLIST, 40)
        prefetch(ids_of(items))
        return web.json_response(items, headers=CORS)
    except Exception as e:  # noqa: BLE001
        return jerr(str(e))


async def h_search(req):
    q = (req.query.get("q") or "").strip()
    if not q:
        return web.json_response({"items": []}, headers=CORS)
    try:
        items = await cached("s:" + q.lower(), LIST_TTL, _flat, "ytsearch30:" + q, 30)
        prefetch(ids_of(items))
        return web.json_response({"items": items}, headers=CORS)
    except Exception as e:  # noqa: BLE001
        return jerr(str(e))


async def related_for(info, vid):
    who = info.get("channel") or info.get("uploader") or ""
    q = who or (info.get("title") or "")[:60]
    try:
        items = await cached("s:" + q.lower(), LIST_TTL, _flat, "ytsearch20:" + q, 20)
    except Exception:  # noqa: BLE001
        return []
    return [i for i in items if not i["url"].endswith(vid)]


async def h_streams(req):
    vid = req.match_info["id"]
    if len(vid) != 11:
        return jerr("bad id", 400)
    try:
        info = await cached("v:" + vid, STREAM_TTL, _video, vid)
    except Exception as e:  # noqa: BLE001
        cache.pop("v:" + vid, None)
        return jerr(str(e).replace("ERROR: ", ""))
    related = await related_for(info, vid)
    prefetch(ids_of(related, 1))   # autoplay candidate
    return web.json_response(stream_response(vid, info, related), headers=CORS)


session: aiohttp.ClientSession | None = None
# googlevideo cuts long open-ended responses, so (like yt-dlp) we fetch bounded chunks.
CHUNK = 2 * 1024 * 1024
sizes: dict[str, int] = {}


def parse_range(value, total):
    """'bytes=a-b' -> (a, b) inclusive, or None if absent/invalid."""
    if not value or not value.startswith("bytes="):
        return None
    a, _, b = value[6:].split(",")[0].strip().partition("-")
    try:
        if a == "":                      # suffix: last N bytes
            n = int(b)
            return max(0, total - n), total - 1
        start = int(a)
        end = int(b) if b else total - 1
        return start, min(end, total - 1)
    except ValueError:
        return None


async def upstream_chunk(fmt, start, end):
    headers = dict(fmt.get("http_headers") or {})
    headers["Range"] = f"bytes={start}-{end}"
    return await session.get(URL(fmt["url"], encoded=True), headers=headers)


async def h_vp(req):
    vid, itag = req.query.get("id", ""), req.query.get("itag", "")
    total = None
    for attempt in range(4):
        try:
            info = await cached("v:" + vid, STREAM_TTL, _video, vid)
        except Exception as e:  # noqa: BLE001
            return jerr(str(e))
        fmt = next((f for f in info.get("formats") or [] if f.get("format_id") == itag), None)
        if not fmt:
            return jerr("format not found", 404)
        wait = (fmt.get("available_at") or 0) - time.time()
        if wait > 0:   # YouTube only unlocks fresh URLs after a delay (~30s)
            await asyncio.sleep(wait + 0.3)
        total = sizes.get(fmt["url"])
        if total:
            break
        # Probe the first byte to learn the total size (also validates the URL).
        try:
            first = await upstream_chunk(fmt, 0, 0)
            first.release()
            status, cr = first.status, first.headers.get("Content-Range", "")
        except aiohttp.ClientError as e:
            status, cr = 0, str(e)
        if status == 206 and "/" in cr:
            total = sizes[fmt["url"]] = int(cr.rsplit("/", 1)[1])
            break
        print(f"[vp] {vid}/{itag} probe failed: {status} {cr[:80]} (attempt {attempt})")
        if status in (401, 403, 410) and attempt >= 1:
            cache.pop("v:" + vid, None)   # URL expired/blocked -> extract again
        await asyncio.sleep(0.3)
    if total is None:
        return jerr("upstream refused", 502)
    rng = parse_range(req.headers.get("Range"), total)
    if rng and rng[0] >= total:
        return web.Response(status=416, headers={"Content-Range": f"bytes */{total}", **CORS})
    start, end = rng if rng else (0, total - 1)

    resp = web.StreamResponse(status=206 if rng else 200)
    resp.headers["Content-Type"] = (fmt.get("ext") == "m4a" and "audio/mp4") or "video/mp4"
    resp.headers["Content-Length"] = str(end - start + 1)
    if rng:
        resp.headers["Content-Range"] = f"bytes {start}-{end}/{total}"
    resp.headers["Accept-Ranges"] = "bytes"
    resp.headers["Access-Control-Allow-Origin"] = "*"
    resp.headers["Cache-Control"] = "private, max-age=3600"
    await resp.prepare(req)
    pos = start
    try:
        while pos <= end:
            up = await upstream_chunk(fmt, pos, min(pos + CHUNK - 1, end))
            try:
                if up.status != 206:
                    break
                async for data in up.content.iter_chunked(64 * 1024):
                    await resp.write(data)
                    pos += len(data)
            finally:
                up.release()
    except (ConnectionResetError, asyncio.CancelledError, aiohttp.ClientError):
        pass  # player closed the connection (seek / pause) – normal
    return resp


async def h_health(req):
    return web.Response(text="ok", headers=CORS)


async def on_startup(app):
    global session
    session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=None, sock_connect=15, sock_read=60))


async def on_cleanup(app):
    await session.close()


def main():
    app = web.Application()
    app.router.add_get("/trending", h_trending)
    app.router.add_get("/search", h_search)
    app.router.add_get("/streams/{id}", h_streams)
    app.router.add_get("/vp", h_vp)
    app.router.add_get("/health", h_health)
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    web.run_app(app, port=PORT, access_log=None)


if __name__ == "__main__":
    main()
