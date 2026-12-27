from __future__ import annotations

import asyncio
import html
import mimetypes
import re
import secrets
import sys
import webbrowser
from dataclasses import dataclass, field
from typing import Any, Callable

# Cap each HTTP 206 byte-range chunk to 1 MiB so even multi-GB movies stream
# smoothly over local Wi-Fi with ~2 MB RAM and 0 bytes written to laptop disk.
CAST_MAX_CHUNK_BYTES = 1024 * 1024
CAST_CHUNK_TIMEOUT_SECONDS = 15.0
MAX_CAST_FILE_SIZE = 20 * 1024 * 1024 * 1024  # 20 GiB metadata sanity limit

_RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")
_SAFE_MIME_RE = re.compile(r"^(video|audio)/[a-zA-Z0-9.+-]+$")


def sanitize_cast_filename(raw_name: str) -> str:
    cleaned = "".join(ch for ch in (raw_name or "") if ch.isprintable()).strip()
    cleaned = cleaned.replace("\\", "/").split("/")[-1].strip()
    return (cleaned or "Phone Video")[:120]


def sanitize_cast_mime(raw_mime: str | None, filename: str) -> str:
    candidate = (raw_mime or "").split(";", 1)[0].strip().lower()
    if _SAFE_MIME_RE.match(candidate):
        return candidate
    guessed, _ = mimetypes.guess_type(filename)
    if guessed and _SAFE_MIME_RE.match(guessed.lower()):
        return guessed.lower()
    return "video/mp4"


def parse_byte_range(
    range_header: str | None,
    total_size: int,
    *,
    max_chunk: int = CAST_MAX_CHUNK_BYTES,
) -> tuple[int, int] | None:
    """Parse an HTTP Range header and clamp the window to at most max_chunk bytes.

    Returns (start, end) inclusive, or None if the range is unsatisfiable.
    """
    if total_size <= 0:
        return None

    if not range_header:
        return 0, min(total_size - 1, max_chunk - 1)

    match = _RANGE_RE.match(range_header.strip())
    if not match:
        return 0, min(total_size - 1, max_chunk - 1)

    start_str, end_str = match.group(1), match.group(2)
    if not start_str and not end_str:
        return None

    if start_str:
        start = int(start_str)
        if start >= total_size:
            return None
        requested_end = int(end_str) if end_str else (total_size - 1)
        if requested_end < start:
            return None
        end = min(requested_end, total_size - 1, start + max_chunk - 1)
        return start, end

    # Suffix range: bytes=-N (last N bytes)
    suffix_len = int(end_str)
    if suffix_len <= 0:
        return None
    start = max(0, total_size - min(suffix_len, max_chunk))
    return start, total_size - 1


@dataclass
class CastSession:
    session_id: str
    filename: str
    size: int
    mime_type: str
    playing: bool = False
    current_time: float = 0.0
    duration: float = 0.0
    volume: float = 1.0
    muted: bool = False
    player_connected: bool = False
    pending_chunks: dict[str, asyncio.Future[bytes]] = field(default_factory=dict)

    def to_status_dict(self) -> dict[str, Any]:
        return {
            "type": "cast_status",
            "active": True,
            "session_id": self.session_id,
            "filename": self.filename,
            "size": self.size,
            "mime_type": self.mime_type,
            "playing": self.playing,
            "current_time": round(self.current_time, 2),
            "duration": round(self.duration, 2),
            "volume": round(self.volume, 2),
            "muted": self.muted,
            "player_connected": self.player_connected,
        }


def _default_open_browser(url: str) -> bool:
    try:
        return bool(webbrowser.open(url, new=2))
    except Exception:
        return False


class CastManager:
    """Zero-disk RAM-only byte-range video relay from phone to laptop browser player."""

    def __init__(
        self,
        *,
        browser_opener: Callable[[str], bool] | None = None,
        chunk_timeout: float = CAST_CHUNK_TIMEOUT_SECONDS,
    ) -> None:
        self._browser_opener = browser_opener or _default_open_browser
        self._chunk_timeout = chunk_timeout
        self._session: CastSession | None = None
        self._player_ws: Any | None = None
        self._http_port: int = 8765

    def set_http_port(self, port: int) -> None:
        self._http_port = port

    @property
    def active_session(self) -> CastSession | None:
        return self._session

    def get_session(self, session_id: str) -> CastSession | None:
        if self._session is not None and secrets.compare_digest(
            self._session.session_id, session_id
        ):
            return self._session
        return None

    def status_payload(self) -> dict[str, Any]:
        if self._session is None:
            return {"type": "cast_status", "active": False}
        return self._session.to_status_dict()

    def start_session(
        self,
        *,
        filename: str,
        size: int,
        mime_type: str | None = None,
        open_player: bool = True,
    ) -> tuple[CastSession, str, bool]:
        if not isinstance(size, int) or isinstance(size, bool) or size <= 0:
            raise ValueError("Video file size must be a positive integer")
        if size > MAX_CAST_FILE_SIZE:
            raise ValueError("Video file size exceeds maximum supported limit")

        self.cancel_pending_chunks("Replaced by a new cast session")
        safe_name = sanitize_cast_filename(filename)
        safe_mime = sanitize_cast_mime(mime_type, safe_name)
        session = CastSession(
            session_id=secrets.token_hex(16),
            filename=safe_name,
            size=size,
            mime_type=safe_mime,
        )
        self._session = session
        player_url = f"http://127.0.0.1:{self._http_port}/cast?session={session.session_id}"
        opened = False
        if open_player:
            opened = bool(self._browser_opener(player_url))
        return session, player_url, opened

    def cancel_pending_chunks(self, reason: str = "Cast session ended") -> None:
        session = self._session
        if session is None:
            return
        for fut in list(session.pending_chunks.values()):
            if not fut.done():
                fut.set_exception(RuntimeError(reason))
        session.pending_chunks.clear()

    async def stop_session(self) -> None:
        self.cancel_pending_chunks("Cast stopped")
        player_ws = self._player_ws
        self._player_ws = None
        self._session = None
        if player_ws is not None:
            try:
                await player_ws.send_json({"type": "cast_stop"})
            except Exception:
                pass

    def register_chunk_request(
        self, session_id: str
    ) -> tuple[str, asyncio.Future[bytes]] | None:
        session = self.get_session(session_id)
        if session is None:
            return None
        loop = asyncio.get_running_loop()
        req_id = secrets.token_hex(8)
        fut: asyncio.Future[bytes] = loop.create_future()
        session.pending_chunks[req_id] = fut
        return req_id, fut

    def finish_chunk_request(self, session_id: str, req_id: str) -> None:
        session = self.get_session(session_id)
        if session is not None:
            session.pending_chunks.pop(req_id, None)

    def resolve_chunk(self, session_id: str, req_id: str, data: bytes) -> bool:
        session = self.get_session(session_id)
        if session is None:
            return False
        fut = session.pending_chunks.pop(req_id, None)
        if fut is None or fut.done():
            return False
        fut.set_result(data)
        return True

    @property
    def chunk_timeout(self) -> float:
        return self._chunk_timeout

    async def attach_player_ws(self, session_id: str, ws: Any) -> bool:
        session = self.get_session(session_id)
        if session is None:
            return False
        self._player_ws = ws
        session.player_connected = True
        return True

    def detach_player_ws(self, ws: Any) -> None:
        if self._player_ws is ws:
            self._player_ws = None
            if self._session is not None:
                self._session.player_connected = False

    async def send_player_command(self, command: dict[str, Any]) -> bool:
        if self._player_ws is None:
            return False
        try:
            await self._player_ws.send_json(command)
            return True
        except Exception:
            return False

    def update_playback_state(self, session_id: str, state: dict[str, Any]) -> CastSession | None:
        session = self.get_session(session_id)
        if session is None:
            return None
        if isinstance(state.get("playing"), bool):
            session.playing = state["playing"]
        if isinstance(state.get("current_time"), (int, float)) and not isinstance(
            state.get("current_time"), bool
        ):
            session.current_time = max(0.0, float(state["current_time"]))
        if isinstance(state.get("duration"), (int, float)) and not isinstance(
            state.get("duration"), bool
        ):
            session.duration = max(0.0, float(state["duration"]))
        if isinstance(state.get("volume"), (int, float)) and not isinstance(
            state.get("volume"), bool
        ):
            session.volume = max(0.0, min(1.0, float(state["volume"])))
        if isinstance(state.get("muted"), bool):
            session.muted = state["muted"]
        return session


def render_cast_player_html(session: CastSession | None) -> str:
    """Return a clean, dark, self-contained Cinema Player HTML page for the laptop."""
    if session is None:
        return (
            "<!doctype html><html lang='en'><head><meta charset='utf-8'>"
            "<title>Digital Keyboard Cinema</title>"
            "<style>body{margin:0;background:#09090b;color:#e4e4e7;font-family:system-ui,sans-serif;"
            "display:flex;align-items:center;justify-content:center;height:100vh;text-align:center}"
            ".card{max-width:440px;padding:28px;border:1px solid #27272a;border-radius:18px;background:#18181b}"
            "p{color:#a1a1aa;font-size:14px;line-height:1.5}</style></head>"
            "<body><div class='card'><h2>No Active Movie Cast</h2>"
            "<p>Open <b>More → Cast</b> on your phone and pick a video file to stream it straight to this laptop with zero disk usage.</p>"
            "</div></body></html>"
        )

    safe_title = html.escape(session.filename)
    safe_sid = html.escape(session.session_id)
    stream_url = f"/api/cast/{safe_sid}/stream"

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>{safe_title} — Digital Keyboard Cinema</title>
  <style>
    * {{ box-sizing: border-box; }}
    html, body {{
      margin: 0; padding: 0; width: 100%; height: 100%;
      background: #000; color: #f4f4f5;
      font-family: system-ui, -apple-system, Segoe UI, sans-serif;
      overflow: hidden;
    }}
    .wrap {{
      position: relative; width: 100%; height: 100%;
      display: flex; align-items: center; justify-content: center;
      background: #000;
    }}
    video {{
      width: 100%; height: 100%; object-fit: contain; background: #000;
    }}
    .hud {{
      position: fixed; top: 14px; left: 16px; right: 16px;
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      pointer-events: none; transition: opacity 0.25s ease;
    }}
    .pill {{
      pointer-events: auto;
      display: inline-flex; align-items: center; gap: 8px;
      background: rgba(9, 9, 11, 0.78); backdrop-filter: blur(8px);
      border: 1px solid rgba(63, 63, 70, 0.7); border-radius: 999px;
      padding: 8px 14px; font-size: 13px; color: #e4e4e7;
    }}
    .dot {{
      width: 8px; height: 8px; border-radius: 50%; background: #34d399;
      box-shadow: 0 0 8px rgba(52, 211, 153, 0.8);
    }}
    button.btn {{
      pointer-events: auto; cursor: pointer;
      background: #10b981; color: #fff; border: 0; border-radius: 999px;
      padding: 8px 16px; font-size: 13px; font-weight: 600;
    }}
    button.btn:hover {{ background: #059669; }}
    .overlay {{
      position: fixed; inset: 0; display: none;
      align-items: center; justify-content: center;
      background: rgba(0,0,0,0.68); z-index: 20;
    }}
    .overlay.visible {{ display: flex; }}
    .overlay-card {{
      text-align: center; padding: 28px 32px; border-radius: 20px;
      background: #18181b; border: 1px solid #27272a; max-width: 420px;
    }}
    .overlay-card h2 {{ margin: 0 0 8px; font-size: 20px; }}
    .overlay-card p {{ margin: 0 0 18px; color: #a1a1aa; font-size: 14px; }}
  </style>
</head>
<body>
  <div class="wrap">
    <video id="player" src="{stream_url}" controls autoplay playsinline preload="metadata"></video>
    <div class="hud" id="hud">
      <div class="pill">
        <span class="dot"></span>
        <span>Streaming from phone (0 MB disk): <b>{safe_title}</b></span>
      </div>
      <button class="btn" id="fsBtn" type="button">⛶ Fullscreen</button>
    </div>
    <div class="overlay" id="overlay">
      <div class="overlay-card">
        <h2 id="overlayTitle">Ready to Play</h2>
        <p id="overlayDesc">Click below to start movie playback with sound in fullscreen.</p>
        <button class="btn" id="startBtn" type="button">▶ Start Playback</button>
      </div>
    </div>
  </div>
  <script>
    const sessionId = "{safe_sid}";
    const video = document.getElementById("player");
    const fsBtn = document.getElementById("fsBtn");
    const overlay = document.getElementById("overlay");
    const overlayTitle = document.getElementById("overlayTitle");
    const overlayDesc = document.getElementById("overlayDesc");
    const startBtn = document.getElementById("startBtn");

    function enterFullscreen() {{
      const el = document.documentElement;
      if (document.fullscreenElement) {{
        document.exitFullscreen().catch(() => {{}});
      }} else if (el.requestFullscreen) {{
        el.requestFullscreen().catch(() => {{}});
      }}
    }}

    fsBtn.addEventListener("click", enterFullscreen);
    startBtn.addEventListener("click", () => {{
      overlay.classList.remove("visible");
      video.muted = false;
      video.play().catch(() => {{}});
      enterFullscreen();
    }});

    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(proto + "//" + location.host + "/ws/cast-player/" + sessionId);

    function sendState() {{
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({{
        type: "player_state",
        playing: !video.paused && !video.ended,
        current_time: Number.isFinite(video.currentTime) ? video.currentTime : 0,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        volume: video.volume,
        muted: video.muted
      }}));
    }}

    ws.onopen = () => sendState();
    ws.onmessage = (ev) => {{
      try {{
        const msg = JSON.parse(ev.data);
        if (msg.type === "cast_stop") {{
          video.pause();
          video.removeAttribute("src");
          video.load();
          overlayTitle.textContent = "Cast Ended";
          overlayDesc.textContent = "Your phone stopped streaming this movie. You can close this tab.";
          startBtn.style.display = "none";
          overlay.classList.add("visible");
          return;
        }}
        if (msg.type === "cast_control") {{
          const act = msg.action;
          if (act === "play") {{
            video.play().catch(() => overlay.classList.add("visible"));
          }} else if (act === "pause") {{
            video.pause();
          }} else if (act === "toggle") {{
            if (video.paused) video.play().catch(() => overlay.classList.add("visible"));
            else video.pause();
          }} else if (act === "seek" && typeof msg.value === "number") {{
            video.currentTime = Math.max(0, msg.value);
          }} else if (act === "seek_by" && typeof msg.value === "number") {{
            video.currentTime = Math.max(0, (video.currentTime || 0) + msg.value);
          }} else if (act === "volume" && typeof msg.value === "number") {{
            video.volume = Math.max(0, Math.min(1, msg.value));
            if (video.volume > 0 && video.muted) video.muted = false;
          }} else if (act === "mute") {{
            video.muted = typeof msg.muted === "boolean" ? msg.muted : !video.muted;
          }} else if (act === "fullscreen") {{
            enterFullscreen();
          }}
          setTimeout(sendState, 80);
        }}
      }} catch (_e) {{}}
    }};

    ["play", "pause", "seeked", "volumechange", "loadedmetadata", "ended"].forEach((evt) => {{
      video.addEventListener(evt, sendState);
    }});
    setInterval(sendState, 600);

    // Attempt autoplay; if browser blocks unmuted autoplay, show 1-click Start overlay
    video.play().catch(() => {{
      overlay.classList.add("visible");
    }});
  </script>
</body>
</html>"""
