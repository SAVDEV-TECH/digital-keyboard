from __future__ import annotations

import argparse
import asyncio
import json
import os
import socket
import sys
import threading
import urllib.parse
from pathlib import Path
from typing import Any, Callable

import qrcode
import uvicorn
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

# Support running both as `python agent/main.py` and as `from agent.main import ...`
_AGENT_DIR = Path(__file__).resolve().parent
if str(_AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(_AGENT_DIR))

from audio import AudioController  # noqa: E402
from auth import AuthManager, default_paired_devices_path  # noqa: E402
from autostart import (  # noqa: E402
    is_autostart_enabled,
    is_autostart_supported,
    set_autostart_enabled,
)
from cast import CastManager, parse_byte_range, render_cast_player_html  # noqa: E402
from files import FileReceiver, format_byte_size  # noqa: E402
from keys import KeyController  # noqa: E402
from launcher import AppLauncher  # noqa: E402
from monitor import SystemMonitor  # noqa: E402
from mouse import MouseController  # noqa: E402
from notify import Notifier  # noqa: E402
from scheduler import PowerScheduler  # noqa: E402
from screen import ScreenCapturer  # noqa: E402
from system_ctrl import SystemController  # noqa: E402
from tls import LocalTlsCert, ensure_local_tls_cert  # noqa: E402
from ui import UIEvent  # noqa: E402
from updates import UpdateChecker  # noqa: E402


AGENT_VERSION = "6.6.0"
DEFAULT_HOST = "0.0.0.0"
DEFAULT_PORT = 8765


def get_web_out_dir() -> Path:
    """Resolve the built Next.js static export directory (web/out).

    Works both when running from source and when bundled with PyInstaller.
    """
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS) / "web" / "out"  # type: ignore[attr-defined]
    return Path(__file__).resolve().parent.parent / "web" / "out"


def get_lan_ip() -> str:
    """Detect the machine's primary local-network IPv4 address.

    Uses a non-transmitting UDP socket connect so it works even on an offline
    Wi-Fi network or phone hotspot without internet access.
    """
    for probe_ip, probe_port in (("10.255.255.255", 1), ("8.8.8.8", 80)):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                sock.connect((probe_ip, probe_port))
                ip = sock.getsockname()[0]
                if ip and not ip.startswith("127."):
                    return ip
        except OSError:
            continue

    try:
        ip = socket.gethostbyname(socket.gethostname())
        if ip and not ip.startswith("127."):
            return ip
    except OSError:
        pass

    return "127.0.0.1"


_IGNORED_IFACE_TOKENS = (
    "loopback",
    "vethernet",
    "wsl",
    "docker",
    "br-",
    "veth",
    "vmnet",
    "virtualbox",
    "vbox",
    "hyper-v",
    "tailscale",
    "wireguard",
    "nordlynx",
    "zerotier",
    "teredo",
    "isatap",
)


def classify_adapter_label(iface_name: str, ip: str) -> str:
    """Return a layman-friendly label for a network adapter (USB Cable, Wi-Fi / Hotspot, Ethernet)."""
    low = (iface_name or "").lower()
    if (
        any(tok in low for tok in ("rndis", "ndis", "usb", "android", "tether", "apple mobile"))
        or ip.startswith("192.168.42.")
        or ip.startswith("172.20.10.")
    ):
        return "USB Cable"
    if any(tok in low for tok in ("wi-fi", "wifi", "wlan", "wireless", "airport")) or low.startswith("wl"):
        return "Wi-Fi / Hotspot"
    if any(tok in low for tok in ("ethernet", "eth", "enp", "lan")):
        return "Ethernet"
    short = (iface_name or "Local").strip()
    return short[:18] if short else "Local"


def list_local_network_endpoints(
    port: int,
    tls_port: int | None = None,
) -> list[dict[str, str]]:
    """List active local IPv4 addresses (Wi-Fi, Phone Hotspot, USB Tethering, Ethernet) for QR switching."""
    primary_ip = get_lan_ip()
    found: list[dict[str, str]] = []
    seen_ips: set[str] = set()

    try:
        import psutil

        addrs = psutil.net_if_addrs()
        stats = psutil.net_if_stats()
        for iface_name, addr_list in addrs.items():
            low = iface_name.lower()
            if any(tok in low for tok in _IGNORED_IFACE_TOKENS):
                continue
            st = stats.get(iface_name)
            if st is not None and not st.isup:
                continue
            for addr in addr_list:
                if getattr(addr, "family", None) != socket.AF_INET:
                    continue
                ip = str(addr.address or "").strip()
                if not ip or ip.startswith("127.") or ip.startswith("169.254."):
                    continue
                if ip in seen_ips:
                    continue
                seen_ips.add(ip)
                found.append(
                    {
                        "label": classify_adapter_label(iface_name, ip),
                        "interface": iface_name,
                        "ip": ip,
                        "http_url": f"http://{ip}:{port}",
                        "https_url": f"https://{ip}:{tls_port}" if tls_port else "",
                    }
                )
    except Exception:
        pass

    if primary_ip and primary_ip not in seen_ips and not primary_ip.startswith("127."):
        found.insert(
            0,
            {
                "label": classify_adapter_label("", primary_ip),
                "interface": "primary",
                "ip": primary_ip,
                "http_url": f"http://{primary_ip}:{port}",
                "https_url": f"https://{primary_ip}:{tls_port}" if tls_port else "",
            },
        )
    elif primary_ip in seen_ips:
        found.sort(key=lambda item: (0 if item["ip"] == primary_ip else 1, 0 if item["label"] == "USB Cable" else 1))

    if not found:
        fallback_ip = primary_ip or "127.0.0.1"
        found.append(
            {
                "label": "Local",
                "interface": "local",
                "ip": fallback_ip,
                "http_url": f"http://{fallback_ip}:{port}",
                "https_url": f"https://{fallback_ip}:{tls_port}" if tls_port else "",
            }
        )
    return found


def render_qr_text(url: str) -> str:
    """Render a terminal-friendly QR code string, falling back to plain ASCII."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=1,
        border=2,
    )
    qr.add_data(url)
    qr.make(fit=True)

    matrix = qr.get_matrix()
    lines: list[str] = []

    for row_idx in range(0, len(matrix), 2):
        top = matrix[row_idx]
        bottom = matrix[row_idx + 1] if row_idx + 1 < len(matrix) else [False] * len(top)
        chars: list[str] = []
        for t, b in zip(top, bottom):
            if t and b:
                chars.append(" ")
            elif t and not b:
                chars.append("▄")
            elif not t and b:
                chars.append("▀")
            else:
                chars.append("█")
        lines.append("".join(chars))

    unicode_qr = "\n".join(lines)
    try:
        encoding = (sys.stdout.encoding if sys.stdout else None) or "utf-8"
        unicode_qr.encode(encoding)
        return unicode_qr
    except UnicodeEncodeError:
        ascii_lines = [
            "".join("  " if cell else "##" for cell in row)
            for row in matrix
        ]
        return "\n".join(ascii_lines)


class AgentController:
    """Coordinates auth, single active phone connection, input, files, screen, launcher, and monitor."""

    def __init__(
        self,
        *,
        auth: AuthManager | None = None,
        keys: KeyController | None = None,
        mouse: MouseController | None = None,
        system: SystemController | None = None,
        files: FileReceiver | None = None,
        screen: ScreenCapturer | None = None,
        launcher: AppLauncher | None = None,
        monitor: SystemMonitor | None = None,
        audio: AudioController | None = None,
        updates: UpdateChecker | None = None,
        scheduler: PowerScheduler | None = None,
        notifier: Notifier | None = None,
        cast: CastManager | None = None,
        on_ui_event: Callable[[UIEvent], None] | None = None,
    ) -> None:
        self.auth = auth or AuthManager(storage_path=default_paired_devices_path())
        self.keys = keys or KeyController()
        self.mouse = mouse or MouseController()
        self.system = system or SystemController()
        self.files = files or FileReceiver()
        self.screen = screen or ScreenCapturer()
        self.launcher = launcher or AppLauncher()
        self.monitor = monitor or SystemMonitor()
        self.audio = audio or AudioController()
        self.updates = updates or UpdateChecker(current_version=AGENT_VERSION)
        self.notifier = notifier or Notifier()
        self.cast = cast or CastManager()
        self.scheduler = scheduler or PowerScheduler(
            executor=self._execute_scheduled_power_action,
            on_fired=lambda action: self.emit_ui(
                UIEvent(kind="notice", message=f"Scheduled {action} timer triggered.")
            ),
        )
        self._on_ui_event = on_ui_event
        self._active_ws: WebSocket | None = None
        self._active_ip: str = ""
        self._active_device_name: str = ""
        self._active_device_id: str | None = None
        self._tls_port: int | None = None
        self._lock = asyncio.Lock()

    async def send_to_phone(self, payload: dict[str, Any]) -> bool:
        ws = self._active_ws
        if ws is None:
            return False
        try:
            await ws.send_json(payload)
            return True
        except Exception:
            return False

    def set_tls_port(self, port: int | None) -> None:
        self._tls_port = port

    @property
    def tls_port(self) -> int | None:
        return self._tls_port

    def set_ui_callback(self, callback: Callable[[UIEvent], None] | None) -> None:
        self._on_ui_event = callback

    def emit_ui(self, event: UIEvent) -> None:
        if self._on_ui_event is not None:
            try:
                self._on_ui_event(event)
            except Exception:
                pass

    def release_all_inputs(self) -> None:
        """Ensure no keyboard modifiers or mouse buttons remain stuck."""
        self.keys.release_all()
        self.mouse.release_all()

    def _execute_scheduled_power_action(self, action: str) -> None:
        self.release_all_inputs()
        self.system.execute(action, confirm=True)

    @property
    def active_client_ip(self) -> str:
        return self._active_ip

    @property
    def active_device_name(self) -> str:
        return self._active_device_name

    @property
    def active_device_id(self) -> str | None:
        return self._active_device_id

    @property
    def is_connected(self) -> bool:
        return self._active_ws is not None

    async def activate_connection(
        self,
        ws: WebSocket,
        client_ip: str,
        *,
        via_pin: bool,
        device_name: str = "Phone",
        device_id: str | None = None,
    ) -> bool:
        """Register ws as the sole active controller, kicking any prior phone."""
        kicked_previous = False
        previous_ws: WebSocket | None = None
        previous_ip = ""

        async with self._lock:
            if self._active_ws is not None and self._active_ws is not ws:
                previous_ws = self._active_ws
                previous_ip = self._active_ip
                kicked_previous = True
            self._active_ws = ws
            self._active_ip = client_ip
            self._active_device_name = device_name
            self._active_device_id = device_id

        if previous_ws is not None:
            self.release_all_inputs()
            try:
                await previous_ws.send_json(
                    {
                        "type": "notice",
                        "code": "kicked",
                        "message": "Disconnected because another phone connected.",
                    }
                )
            except Exception:
                pass
            try:
                await previous_ws.close(code=4001, reason="Replaced by another phone")
            except Exception:
                pass

        notice = ""
        if kicked_previous:
            action_word = "paired" if via_pin else "connected"
            notice = (
                f"{device_name} ({client_ip}) {action_word}; "
                f"disconnected previous phone ({previous_ip})."
            )
            print(f"[notice] {notice}")

        self.emit_ui(
            UIEvent(
                kind="connected",
                client_ip=client_ip,
                device_name=device_name,
                message=notice,
            )
        )
        self.emit_ui(
            UIEvent(
                kind="devices",
                device_names=tuple(d.name for d in self.auth.paired_devices),
            )
        )
        return kicked_previous

    async def deactivate_connection(self, ws: WebSocket) -> None:
        """Clean up when the active WebSocket closes."""
        was_active = False
        async with self._lock:
            if self._active_ws is ws:
                self._active_ws = None
                self._active_ip = ""
                self._active_device_name = ""
                self._active_device_id = None
                was_active = True

        if was_active:
            self.release_all_inputs()
            await self.cast.stop_session()
            self.emit_ui(UIEvent(kind="disconnected"))

    async def force_disconnect(
        self,
        *,
        revoke_token: bool = True,
        message: str = "Disconnected from laptop.",
    ) -> None:
        """Disconnect the current phone from the laptop UI (Disconnect / Stop)."""
        ws_to_close: WebSocket | None = None
        async with self._lock:
            ws_to_close = self._active_ws
            self._active_ws = None
            self._active_ip = ""
            self._active_device_name = ""
            self._active_device_id = None

        if revoke_token:
            self.auth.revoke_session()
        self.release_all_inputs()
        await self.cast.stop_session()

        if ws_to_close is not None:
            try:
                await ws_to_close.send_json(
                    {
                        "type": "notice",
                        "code": "agent_disconnect",
                        "message": message,
                    }
                )
            except Exception:
                pass
            try:
                await ws_to_close.close(code=4002, reason="Disconnected by laptop")
            except Exception:
                pass

        self.emit_ui(UIEvent(kind="disconnected", message=message))

    async def forget_all_devices(self) -> int:
        """Forget every remembered phone and disconnect any active session."""
        removed = self.auth.forget_all_devices()
        await self.force_disconnect(
            revoke_token=True,
            message="All remembered phones were forgotten on laptop.",
        )
        self.emit_ui(UIEvent(kind="devices", device_names=()))
        return removed

    def handle_authenticated_message(self, payload: dict[str, Any]) -> dict[str, Any] | None:
        """Execute a validated command. Returns reply dict when a response is expected."""
        msg_type = payload.get("type")

        if msg_type == "ping":
            return {"type": "pong"}

        try:
            if msg_type == "text":
                value = payload.get("value")
                if not isinstance(value, str):
                    raise ValueError("text.value must be a string")
                self.keys.type_text(value)
                return None

            if msg_type == "key":
                key_name = payload.get("key")
                action = payload.get("action", "tap")
                if not isinstance(key_name, str) or not isinstance(action, str):
                    raise ValueError("key and action must be strings")
                self.keys.press_key(key_name, action)
                return None

            if msg_type == "shortcut":
                keys_list = payload.get("keys")
                if not isinstance(keys_list, list) or not all(
                    isinstance(k, str) for k in keys_list
                ):
                    raise ValueError("shortcut.keys must be a list of strings")
                self.keys.shortcut(keys_list)
                return None

            if msg_type == "backspace":
                count = payload.get("count", 1)
                if not isinstance(count, int) or isinstance(count, bool):
                    raise ValueError("backspace.count must be an integer")
                self.keys.backspace(count)
                return None

            if msg_type == "mouse_move":
                dx = payload.get("dx", 0)
                dy = payload.get("dy", 0)
                if not isinstance(dx, (int, float)) or not isinstance(dy, (int, float)):
                    raise ValueError("mouse_move dx/dy must be numbers")
                self.mouse.move(dx, dy)
                return None

            if msg_type == "mouse_click":
                button = payload.get("button", "left")
                action = payload.get("action", "click")
                if not isinstance(button, str) or not isinstance(action, str):
                    raise ValueError("mouse_click button/action must be strings")
                self.mouse.click(button, action)
                return None

            if msg_type == "mouse_abs":
                x_norm = payload.get("x_norm")
                y_norm = payload.get("y_norm")
                action = payload.get("action", "click")
                monitor_id = payload.get("monitor")
                if (
                    not isinstance(x_norm, (int, float))
                    or isinstance(x_norm, bool)
                    or not isinstance(y_norm, (int, float))
                    or isinstance(y_norm, bool)
                    or not isinstance(action, str)
                ):
                    raise ValueError("mouse_abs requires numeric x_norm/y_norm and string action")
                px, py = self.screen.norm_to_pixels(
                    x_norm,
                    y_norm,
                    monitor=monitor_id if isinstance(monitor_id, str) else None,
                )
                self.mouse.click_at(px, py, action)
                return None

            if msg_type == "audio_get":
                return self.audio.get_status()

            if msg_type == "audio_set":
                volume = payload.get("volume")
                if not isinstance(volume, (int, float)) or isinstance(volume, bool):
                    raise ValueError("audio_set.volume must be a number between 0 and 100")
                return self.audio.set_volume(volume)

            if msg_type == "audio_mute":
                muted = payload.get("muted")
                if not isinstance(muted, bool):
                    raise ValueError("audio_mute.muted must be a boolean")
                return self.audio.set_mute(muted)

            if msg_type == "scroll":
                dx = payload.get("dx", 0)
                dy = payload.get("dy", 0)
                if not isinstance(dx, (int, float)) or not isinstance(dy, (int, float)):
                    raise ValueError("scroll dx/dy must be numbers")
                self.mouse.scroll(dx, dy)
                return None

            if msg_type == "clipboard_set":
                value = payload.get("value")
                if not isinstance(value, str):
                    raise ValueError("clipboard_set.value must be a string")
                ok = self.keys.set_clipboard(value)
                if ok:
                    return {"type": "clipboard_result", "ok": True}
                return {
                    "type": "clipboard_result",
                    "ok": False,
                    "message": "Could not write to laptop clipboard.",
                }

            if msg_type == "clipboard_get":
                value = self.keys.get_clipboard()
                return {"type": "clipboard", "value": value}

            if msg_type == "system":
                action = payload.get("action")
                if not isinstance(action, str) or not action.strip():
                    raise ValueError("system.action must be a string")
                if action.strip().lower() in ("lock", "sleep", "restart", "shutdown"):
                    self.release_all_inputs()
                return self.system.execute(
                    action,
                    value=payload.get("value"),
                    confirm=bool(payload.get("confirm", False)),
                )

            if msg_type == "open_url":
                url = payload.get("url")
                if not isinstance(url, str):
                    raise ValueError("open_url.url must be a string")
                ok, message = self.launcher.open_url(url)
                return {"type": "launch_result", "ok": ok, "message": message}

            if msg_type == "launch_app":
                app_id = payload.get("app")
                if not isinstance(app_id, str):
                    raise ValueError("launch_app.app must be a string")
                ok, message = self.launcher.launch_app(app_id)
                return {"type": "launch_result", "ok": ok, "message": message}

            if msg_type == "status_get":
                snap = self.monitor.snapshot()
                return {"type": "laptop_status", **snap}

            if msg_type == "privacy_shield":
                mode = str(payload.get("mode", "hide_mute")).strip().lower()
                if mode not in ("hide_mute", "lock_mute"):
                    raise ValueError("privacy_shield.mode must be 'hide_mute' or 'lock_mute'")
                self.release_all_inputs()
                self.keys.press_key("volume_mute", "tap")
                if mode == "lock_mute":
                    lock_res = self.system.execute("lock")
                    return {
                        "type": "system_result",
                        "action": "privacy_shield",
                        "ok": True,
                        "message": (
                            "Muted audio & locked laptop."
                            if lock_res.get("ok")
                            else "Muted audio (lock is Windows-only)."
                        ),
                    }
                self.keys.shortcut(["win", "d"])
                return {
                    "type": "system_result",
                    "action": "privacy_shield",
                    "ok": True,
                    "message": "Privacy Shield active: muted audio & minimized all windows.",
                }

            if msg_type == "timer_set":
                action = payload.get("action")
                if not isinstance(action, str):
                    raise ValueError("timer_set.action must be a string")
                seconds = payload.get("seconds")
                minutes = payload.get("minutes")
                if isinstance(seconds, (int, float)) and not isinstance(seconds, bool):
                    delay_s = seconds
                elif isinstance(minutes, (int, float)) and not isinstance(minutes, bool):
                    delay_s = minutes * 60
                else:
                    raise ValueError("timer_set requires minutes or seconds")
                res = self.scheduler.schedule(action, delay_s)
                self.emit_ui(UIEvent(kind="notice", message=res["message"]))
                return res

            if msg_type == "timer_cancel":
                res = self.scheduler.cancel()
                self.emit_ui(UIEvent(kind="notice", message=res["message"]))
                return res

            if msg_type == "timer_get":
                return self.scheduler.status()

            if msg_type == "find_laptop":
                ok, message = self.notifier.ring_chime()
                self.emit_ui(UIEvent(kind="notice", message="Find My Laptop ping received!"))
                return {
                    "type": "system_result",
                    "action": "find_laptop",
                    "ok": ok,
                    "message": message,
                }

            if msg_type == "notify_laptop":
                message_text = payload.get("message")
                title_text = payload.get("title", "Phone Message")
                if not isinstance(message_text, str):
                    raise ValueError("notify_laptop.message must be a string")
                ok, reply_msg = self.notifier.send_toast(
                    message_text,
                    title=title_text if isinstance(title_text, str) else "Phone Message",
                )
                self.emit_ui(UIEvent(kind="notice", message=f"Phone: {message_text.strip()[:120]}"))
                return {
                    "type": "system_result",
                    "action": "notify_laptop",
                    "ok": ok,
                    "message": reply_msg,
                }

            return {"type": "error", "message": f"Unknown message type: {msg_type!r}"}
        except ValueError as exc:
            return {"type": "error", "message": str(exc)}


def _extract_bearer_token(request: Request) -> str | None:
    auth_header = request.headers.get("authorization", "")
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        return token or None
    return None


def create_app(controller: AgentController | None = None) -> FastAPI:
    agent = controller or AgentController()
    app = FastAPI(title="Digital Keyboard Agent", version=AGENT_VERSION)
    app.state.controller = agent

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def no_cache_html_middleware(request: Request, call_next: Callable[..., Any]) -> Response:
        response: Response = await call_next(request)
        content_type = response.headers.get("content-type", "").lower()
        if request.url.path in ("/", "/index.html") or "text/html" in content_type:
            response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
        return response

    def _require_auth(request: Request) -> str | None:
        token = _extract_bearer_token(request)
        if not token or not agent.auth.verify_token(token).ok:
            return None
        return token

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "version": AGENT_VERSION,
            "hostname": socket.gethostname(),
            "connected": agent.is_connected,
            "remembered_devices": len(agent.auth.paired_devices),
            "tls_port": agent.tls_port,
        }

    @app.get("/api/update-check")
    async def check_updates(request: Request) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        result = await asyncio.to_thread(agent.updates.check)
        return JSONResponse(status_code=200, content=result)

    @app.post("/api/update-apply")
    async def apply_update_endpoint(request: Request) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        info = await asyncio.to_thread(agent.updates.check)
        download_url = info.get("download_url")
        if not info.get("ok") or not info.get("update_available") or not isinstance(download_url, str):
            return JSONResponse(
                status_code=400,
                content={
                    "ok": False,
                    "message": info.get("message") or "No newer Windows release is available.",
                },
            )
        if not agent.updates.can_self_update():
            return JSONResponse(
                status_code=400,
                content={
                    "ok": False,
                    "message": "Automatic laptop self-update works inside the packaged Windows DigitalKeyboard.exe.",
                    "download_url": download_url,
                },
            )

        def _bg_apply() -> None:
            def _on_prog(pct: int) -> None:
                agent.emit_ui(
                    UIEvent(
                        kind="update_progress",
                        update_progress=pct,
                        message=f"Downloading v{info.get('latest_version')}… {pct}%",
                    )
                )

            ok, msg = agent.updates.apply_windows_update(
                download_url,
                on_progress=_on_prog,
            )
            if ok:
                agent.emit_ui(UIEvent(kind="notice", message=msg))
                agent.emit_ui(UIEvent(kind="quit"))
            else:
                agent.emit_ui(UIEvent(kind="update_progress", update_progress=None, message=msg))

        threading.Thread(target=_bg_apply, daemon=True).start()
        return JSONResponse(
            status_code=200,
            content={
                "ok": True,
                "latest_version": info.get("latest_version"),
                "message": f"Downloading v{info.get('latest_version')} on your laptop — Digital Keyboard will restart automatically in a few seconds.",
            },
        )

    @app.post("/api/upload")
    async def upload_file(request: Request) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )

        raw_header_name = request.headers.get("x-file-name", "upload.bin")
        decoded_name = urllib.parse.unquote(raw_header_name)
        try:
            record = await agent.files.save_stream(decoded_name, request.stream())
        except ValueError as exc:
            return JSONResponse(
                status_code=413,
                content={"ok": False, "message": str(exc)},
            )
        except OSError as exc:
            return JSONResponse(
                status_code=500,
                content={"ok": False, "message": f"Failed to save file: {exc}"},
            )

        agent.emit_ui(
            UIEvent(
                kind="notice",
                message=f"Saved {record.name} ({format_byte_size(record.size)}) → Downloads\\DigitalKeyboard",
            )
        )
        return JSONResponse(
            status_code=200,
            content={"ok": True, "file": record.to_dict()},
        )

    @app.get("/api/uploads")
    async def list_uploads(request: Request) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        return JSONResponse(
            status_code=200,
            content={
                "ok": True,
                "folder": str(agent.files.download_dir),
                "files": [f.to_dict() for f in agent.files.recent_files],
            },
        )

    @app.get("/api/files/browse")
    async def browse_files(
        request: Request,
        root: str = "downloads",
        path: str = "",
    ) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        try:
            listing = agent.files.browse(root, path)
            return JSONResponse(status_code=200, content=listing)
        except PermissionError as exc:
            return JSONResponse(status_code=403, content={"ok": False, "message": str(exc)})
        except ValueError as exc:
            return JSONResponse(status_code=400, content={"ok": False, "message": str(exc)})

    @app.get("/api/files/download")
    async def download_file(
        request: Request,
        root: str = "downloads",
        path: str = "",
    ) -> Response:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        try:
            target = agent.files.resolve_download_file(root, path)
        except PermissionError as exc:
            return JSONResponse(status_code=403, content={"ok": False, "message": str(exc)})
        except FileNotFoundError as exc:
            return JSONResponse(status_code=404, content={"ok": False, "message": str(exc)})
        except ValueError as exc:
            code = 413 if "limit" in str(exc).lower() else 400
            return JSONResponse(status_code=code, content={"ok": False, "message": str(exc)})

        return FileResponse(
            path=str(target),
            filename=target.name,
            media_type="application/octet-stream",
        )

    @app.get("/api/screen/monitors")
    async def list_screen_monitors(request: Request) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        monitors = [m.to_dict() for m in agent.screen.list_monitors()]
        return JSONResponse(status_code=200, content={"ok": True, "monitors": monitors})

    @app.get("/api/screen")
    async def capture_screen(
        request: Request,
        max_width: int = 960,
        quality: int = 65,
        monitor: str | None = None,
    ) -> Response:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        try:
            frame = agent.screen.capture_jpeg(
                max_width=max_width,
                quality=quality,
                monitor=monitor,
            )
        except Exception as exc:
            return JSONResponse(
                status_code=503,
                content={"ok": False, "message": f"Screen capture unavailable: {exc}"},
            )
        return Response(
            content=frame.jpeg_bytes,
            media_type="image/jpeg",
            headers={
                "X-Screen-Width": str(frame.screen_width),
                "X-Screen-Height": str(frame.screen_height),
                "X-Monitor-Id": frame.monitor_id,
                "Cache-Control": "no-store",
            },
        )

    @app.get("/api/devices")
    async def list_devices(request: Request) -> JSONResponse:
        token = _require_auth(request)
        if not token:
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        current_id = agent.auth.get_device_id_for_token(token)
        devices = [
            {
                "id": d.id,
                "name": d.name,
                "paired_at": d.paired_at,
                "last_seen": d.last_seen,
                "is_current": d.id == current_id,
            }
            for d in agent.auth.paired_devices
        ]
        return JSONResponse(status_code=200, content={"ok": True, "devices": devices})

    @app.post("/api/devices/{device_id}/rename")
    async def rename_device(device_id: str, request: Request) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        try:
            body = await request.json()
        except Exception:
            return JSONResponse(status_code=400, content={"ok": False, "message": "Invalid JSON"})
        new_name = body.get("name") if isinstance(body, dict) else None
        if not isinstance(new_name, str) or not new_name.strip():
            return JSONResponse(
                status_code=400,
                content={"ok": False, "message": "Device name is required"},
            )
        updated = agent.auth.rename_device(device_id, new_name)
        if updated is None:
            return JSONResponse(
                status_code=404,
                content={"ok": False, "message": "Device not found"},
            )
        agent.emit_ui(
            UIEvent(
                kind="devices",
                device_names=tuple(d.name for d in agent.auth.paired_devices),
            )
        )
        return JSONResponse(
            status_code=200,
            content={"ok": True, "device": {"id": updated.id, "name": updated.name}},
        )

    @app.delete("/api/devices/{device_id}")
    async def delete_device(device_id: str, request: Request) -> JSONResponse:
        token = _require_auth(request)
        if not token:
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        current_id = agent.auth.get_device_id_for_token(token)
        removed = agent.auth.forget_device(device_id)
        if not removed:
            return JSONResponse(
                status_code=404,
                content={"ok": False, "message": "Device not found"},
            )
        agent.emit_ui(
            UIEvent(
                kind="devices",
                device_names=tuple(d.name for d in agent.auth.paired_devices),
            )
        )
        if current_id == device_id:
            await agent.force_disconnect(
                revoke_token=True,
                message="This phone was removed from remembered devices.",
            )
        return JSONResponse(status_code=200, content={"ok": True, "removed": device_id})

    def _is_loopback(client: Any) -> bool:
        host = getattr(client, "host", "") if client else ""
        return host in ("127.0.0.1", "::1", "localhost", "testclient")

    @app.post("/api/cast/start")
    async def cast_start(request: Request) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        try:
            body = await request.json()
        except Exception:
            return JSONResponse(status_code=400, content={"ok": False, "message": "Invalid JSON"})
        if not isinstance(body, dict):
            return JSONResponse(status_code=400, content={"ok": False, "message": "Invalid payload"})

        filename = str(body.get("filename") or "Phone Video")
        size = body.get("size")
        mime_type = body.get("mime_type")
        open_player = bool(body.get("open_player", True))
        try:
            session, player_url, opened = agent.cast.start_session(
                filename=filename,
                size=size,
                mime_type=mime_type if isinstance(mime_type, str) else None,
                open_player=open_player,
            )
        except ValueError as exc:
            return JSONResponse(status_code=400, content={"ok": False, "message": str(exc)})

        agent.emit_ui(
            UIEvent(kind="notice", message=f"Casting \"{session.filename}\" to laptop screen (0 MB disk).")
        )
        status = session.to_status_dict()
        await agent.send_to_phone(status)
        return JSONResponse(
            status_code=200,
            content={
                "ok": True,
                "session_id": session.session_id,
                "player_url": player_url,
                "opened": opened,
                "status": status,
            },
        )

    @app.post("/api/cast/stop")
    async def cast_stop_http(request: Request) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        await agent.cast.stop_session()
        status = agent.cast.status_payload()
        await agent.send_to_phone(status)
        agent.emit_ui(UIEvent(kind="notice", message="Movie cast stopped."))
        return JSONResponse(status_code=200, content={"ok": True, "status": status})

    @app.post("/api/cast/{session_id}/chunk/{req_id}")
    async def cast_upload_chunk(session_id: str, req_id: str, request: Request) -> JSONResponse:
        if not _require_auth(request):
            return JSONResponse(
                status_code=401,
                content={"ok": False, "message": "Authentication required"},
            )
        data = await request.body()
        resolved = agent.cast.resolve_chunk(session_id, req_id, data)
        if not resolved:
            return JSONResponse(
                status_code=404,
                content={"ok": False, "message": "Chunk request expired or unknown"},
            )
        return JSONResponse(status_code=200, content={"ok": True, "bytes": len(data)})

    @app.get("/cast", response_class=HTMLResponse)
    async def cast_player_page(request: Request, session: str | None = None) -> HTMLResponse:
        if not _is_loopback(request.client) and not _require_auth(request):
            return HTMLResponse(
                status_code=403,
                content="<h1>403 Forbidden</h1><p>Cinema Player is local to the laptop.</p>",
            )
        active = (
            agent.cast.get_session(session)
            if isinstance(session, str) and session
            else agent.cast.active_session
        )
        return HTMLResponse(
            status_code=200,
            content=render_cast_player_html(active),
            headers={"Cache-Control": "no-store"},
        )

    @app.head("/api/cast/{session_id}/stream")
    async def cast_stream_head(session_id: str, request: Request) -> Response:
        if not _is_loopback(request.client) and not _require_auth(request):
            return Response(status_code=403)
        session = agent.cast.get_session(session_id)
        if session is None:
            return Response(status_code=404)
        return Response(
            status_code=200,
            media_type=session.mime_type,
            headers={
                "Accept-Ranges": "bytes",
                "Content-Length": str(session.size),
                "Cache-Control": "no-store",
            },
        )

    @app.get("/api/cast/{session_id}/stream")
    async def cast_stream_range(session_id: str, request: Request) -> Response:
        if not _is_loopback(request.client) and not _require_auth(request):
            return JSONResponse(
                status_code=403,
                content={"ok": False, "message": "Stream is restricted to laptop playback"},
            )
        session = agent.cast.get_session(session_id)
        if session is None:
            return JSONResponse(
                status_code=404,
                content={"ok": False, "message": "Cast session not found"},
            )
        byte_range = parse_byte_range(request.headers.get("range"), session.size)
        if byte_range is None:
            return Response(
                status_code=416,
                headers={"Content-Range": f"bytes */{session.size}"},
            )
        start, end = byte_range
        registered = agent.cast.register_chunk_request(session_id)
        if registered is None:
            return Response(status_code=404)
        req_id, fut = registered

        sent = await agent.send_to_phone(
            {
                "type": "cast_chunk_request",
                "session_id": session_id,
                "req_id": req_id,
                "start": start,
                "end": end,
            }
        )
        if not sent:
            agent.cast.finish_chunk_request(session_id, req_id)
            return Response(status_code=503, content=b"Phone disconnected")

        try:
            chunk = await asyncio.wait_for(fut, timeout=agent.cast.chunk_timeout)
        except Exception:
            agent.cast.finish_chunk_request(session_id, req_id)
            return Response(status_code=504, content=b"Timed out waiting for phone video chunk")

        if not chunk:
            return Response(status_code=204)

        actual_end = min(session.size - 1, start + len(chunk) - 1)
        return Response(
            content=chunk,
            status_code=206,
            media_type=session.mime_type,
            headers={
                "Content-Range": f"bytes {start}-{actual_end}/{session.size}",
                "Accept-Ranges": "bytes",
                "Content-Length": str(len(chunk)),
                "Cache-Control": "no-store",
            },
        )

    @app.websocket("/ws/cast-player/{session_id}")
    async def cast_player_ws(ws: WebSocket, session_id: str) -> None:
        if not _is_loopback(ws.client):
            await ws.close(code=4403)
            return
        await ws.accept()
        attached = await agent.cast.attach_player_ws(session_id, ws)
        if not attached:
            await ws.send_json({"type": "cast_stop"})
            await ws.close(code=4404)
            return

        await agent.send_to_phone(agent.cast.status_payload())
        try:
            while True:
                raw_text = await ws.receive_text()
                try:
                    msg = json.loads(raw_text)
                except json.JSONDecodeError:
                    continue
                if isinstance(msg, dict) and msg.get("type") == "player_state":
                    updated = agent.cast.update_playback_state(session_id, msg)
                    if updated is not None:
                        await agent.send_to_phone(updated.to_status_dict())
        except WebSocketDisconnect:
            pass
        finally:
            agent.cast.detach_player_ws(ws)
            await agent.send_to_phone(agent.cast.status_payload())

    @app.websocket("/ws")
    async def websocket_endpoint(ws: WebSocket) -> None:
        await ws.accept()
        client_ip = ws.client.host if ws.client else "unknown"
        authenticated = False

        try:
            while True:
                raw_text = await ws.receive_text()
                try:
                    payload = json.loads(raw_text)
                except json.JSONDecodeError:
                    await ws.send_json({"type": "error", "message": "Invalid JSON"})
                    continue

                if not isinstance(payload, dict):
                    await ws.send_json({"type": "error", "message": "Message must be an object"})
                    continue

                msg_type = payload.get("type")

                if not authenticated:
                    if msg_type != "auth":
                        await ws.send_json(
                            {
                                "type": "error",
                                "message": "Authentication required before sending commands",
                            }
                        )
                        continue

                    pin = payload.get("pin")
                    token = payload.get("token")
                    remember = bool(payload.get("remember", False))
                    raw_device_name = payload.get("device_name")
                    device_name = raw_device_name if isinstance(raw_device_name, str) else None

                    if isinstance(token, str) and token:
                        outcome = agent.auth.verify_token(token, device_name=device_name)
                    elif isinstance(pin, str):
                        outcome = agent.auth.verify_pin(
                            pin,
                            remember=remember,
                            device_name=device_name,
                        )
                    else:
                        await ws.send_json(
                            {
                                "type": "auth_result",
                                "ok": False,
                                "reason": "invalid_pin",
                            }
                        )
                        continue

                    if outcome.ok and outcome.token:
                        authenticated = True
                        await agent.activate_connection(
                            ws,
                            client_ip,
                            via_pin=outcome.via_pin,
                            device_name=outcome.device_name,
                            device_id=outcome.device_id,
                        )
                        await ws.send_json(
                            {
                                "type": "auth_result",
                                "ok": True,
                                "token": outcome.token,
                                "hostname": socket.gethostname(),
                                "remembered": outcome.remembered,
                                "device_name": outcome.device_name,
                                "agent_version": AGENT_VERSION,
                            }
                        )
                    else:
                        reply: dict[str, Any] = {
                            "type": "auth_result",
                            "ok": False,
                            "reason": outcome.reason or "invalid_pin",
                        }
                        if outcome.attempts_left is not None:
                            reply["attempts_left"] = outcome.attempts_left
                        if outcome.retry_after is not None:
                            reply["retry_after"] = outcome.retry_after
                            agent.emit_ui(
                                UIEvent(
                                    kind="notice",
                                    message=f"Too many wrong PINs from {client_ip}. Locked for {outcome.retry_after}s.",
                                )
                            )
                        await ws.send_json(reply)
                    continue

                # Authenticated: ignore if a newer controller already took over
                if agent._active_ws is not ws:
                    break

                if msg_type == "cast_status_get":
                    await ws.send_json(agent.cast.status_payload())
                    continue

                if msg_type == "cast_stop":
                    await agent.cast.stop_session()
                    agent.emit_ui(UIEvent(kind="notice", message="Movie cast stopped."))
                    await ws.send_json(agent.cast.status_payload())
                    continue

                if msg_type == "cast_control":
                    action = payload.get("action")
                    if not isinstance(action, str):
                        await ws.send_json({"type": "error", "message": "cast_control.action must be a string"})
                        continue
                    cmd: dict[str, Any] = {"type": "cast_control", "action": action}
                    if isinstance(payload.get("value"), (int, float)) and not isinstance(payload.get("value"), bool):
                        cmd["value"] = float(payload["value"])
                    if isinstance(payload.get("muted"), bool):
                        cmd["muted"] = payload["muted"]
                    ok = await agent.cast.send_player_command(cmd)
                    if not ok:
                        await ws.send_json(agent.cast.status_payload())
                    continue

                reply = agent.handle_authenticated_message(payload)
                if reply is not None:
                    await ws.send_json(reply)

        except WebSocketDisconnect:
            pass
        finally:
            await agent.deactivate_connection(ws)

    web_out_dir = get_web_out_dir()
    if web_out_dir.is_dir() and (web_out_dir / "index.html").is_file():
        app.mount(
            "/",
            StaticFiles(directory=str(web_out_dir), html=True),
            name="web",
        )
    else:
        @app.get("/", response_class=HTMLResponse)
        async def root_placeholder() -> str:
            return (
                "<!doctype html><html><body style='font-family:sans-serif;background:#09090b;color:#e4e4e7;padding:2rem'>"
                "<h1>Digital Keyboard Agent</h1>"
                "<p>Static web UI not found at <code>web/out</code>.</p>"
                "<p>Run <code>npm run build</code> inside <code>web/</code> to build the static export, "
                "or run <code>npm run dev -- --hostname 0.0.0.0</code> for development.</p>"
                "</body></html>"
            )

    return app


def _prepare_tls(lan_ip: str, enable_https: bool) -> LocalTlsCert | None:
    if not enable_https:
        return None
    try:
        return ensure_local_tls_cert(lan_ip)
    except Exception:
        return None


def print_startup_banner(
    host: str,
    port: int,
    pin: str,
    *,
    https_url: str | None = None,
    prefer_https: bool = False,
    tls_fingerprint: str = "",
) -> None:
    lan_ip = get_lan_ip()
    http_url = f"http://{lan_ip}:{port}"
    qr_url = https_url if (prefer_https and https_url) else http_url
    web_out_dir = get_web_out_dir()
    has_static_build = web_out_dir.is_dir() and (web_out_dir / "index.html").is_file()
    formatted_pin = f"{pin[:3]} {pin[3:]}"

    print("=" * 56)
    print(f"  Digital Keyboard Agent v{AGENT_VERSION}")
    print("=" * 56)
    print(f"  Laptop   : {socket.gethostname()}")
    print(f"  LAN IP   : {lan_ip}")
    print(f"  Bind     : {host}:{port}")
    print(f"  HTTP URL : {http_url}")
    if https_url:
        print(f"  HTTPS URL: {https_url} (Cert {tls_fingerprint})")
    print(f"  PIN      : {formatted_pin}")
    if has_static_build:
        print(f"  Web UI   : Serving static export from {web_out_dir}")
    else:
        print("  Web UI   : web/out not built yet (dev mode)")
        print(f"  Dev URL  : http://{lan_ip}:3000")
    print("=" * 56)
    print("  Scan this QR code with your phone on the same Wi-Fi:\n")
    print(render_qr_text(qr_url))
    print("\n" + "=" * 56)


def _ensure_stdio_for_windowed_exe() -> None:
    """Prevent Uvicorn crashes when PyInstaller runs with --noconsole on Windows."""
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")


def _can_launch_gui() -> bool:
    if sys.platform != "win32" and not os.environ.get("DISPLAY"):
        return False
    try:
        import tkinter  # noqa: F401

        return True
    except Exception:
        return False


def _create_uvicorn_servers(
    app: FastAPI,
    host: str,
    port: int,
    *,
    tls_port: int | None,
    tls_cert: LocalTlsCert | None,
    log_level: str = "warning",
    disable_log_config: bool = True,
) -> list[uvicorn.Server]:
    base_kwargs: dict[str, Any] = {"log_level": log_level}
    if disable_log_config:
        base_kwargs["log_config"] = None

    servers = [
        uvicorn.Server(
            uvicorn.Config(app, host=host, port=port, **base_kwargs)
        )
    ]
    if tls_cert is not None and tls_port is not None and tls_port != port:
        servers.append(
            uvicorn.Server(
                uvicorn.Config(
                    app,
                    host=host,
                    port=tls_port,
                    ssl_certfile=str(tls_cert.cert_path),
                    ssl_keyfile=str(tls_cert.key_path),
                    **base_kwargs,
                )
            )
        )
    return servers


async def _serve_all(servers: list[uvicorn.Server]) -> None:
    if len(servers) == 1:
        await servers[0].serve()
        return

    http_server, https_server = servers[0], servers[1]

    async def _run_https_safely() -> None:
        try:
            await https_server.serve()
        except Exception:
            # Keep HTTP running even if the TLS port is busy
            pass

    https_task = asyncio.create_task(_run_https_safely())
    try:
        await http_server.serve()
    finally:
        https_server.should_exit = True
        try:
            await asyncio.wait_for(https_task, timeout=2.0)
        except Exception:
            https_task.cancel()


def _is_port_in_use(port: int) -> bool:
    """Return True if another local process is already listening on the port."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.settimeout(0.25)
            return probe.connect_ex(("127.0.0.1", port)) == 0
    except OSError:
        return False


def run_with_gui(
    agent: AgentController,
    app: FastAPI,
    host: str,
    port: int,
    *,
    tls_port: int | None = None,
    enable_https: bool = True,
    prefer_https: bool = False,
    start_minimized: bool = False,
) -> None:
    from tray import TrayController
    from ui import AgentWindow

    _ensure_stdio_for_windowed_exe()
    port_busy = _is_port_in_use(port)
    lan_ip = get_lan_ip()
    http_url = f"http://{lan_ip}:{port}"
    resolved_tls_port = tls_port if tls_port is not None else port + 1
    tls_cert = _prepare_tls(lan_ip, enable_https)
    https_url = (
        f"https://{lan_ip}:{resolved_tls_port}" if tls_cert is not None else None
    )
    agent.set_tls_port(resolved_tls_port if tls_cert is not None else None)
    agent.cast.set_http_port(port)

    active_url_holder = {
        "url": https_url if (prefer_https and https_url) else http_url
    }
    loop_holder: dict[str, asyncio.AbstractEventLoop] = {}
    servers = _create_uvicorn_servers(
        app,
        host,
        port,
        tls_port=resolved_tls_port if tls_cert is not None else None,
        tls_cert=tls_cert,
        log_level="warning",
        disable_log_config=True,
    )

    def _serve() -> None:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop_holder["loop"] = loop
        try:
            loop.run_until_complete(_serve_all(servers))
        finally:
            loop.close()

    server_thread = threading.Thread(target=_serve, daemon=True)
    server_thread.start()

    window_holder: dict[str, AgentWindow] = {}
    tray_holder: dict[str, TrayController] = {}

    def _disconnect() -> None:
        loop = loop_holder.get("loop")
        if loop and not loop.is_closed():
            asyncio.run_coroutine_threadsafe(
                agent.force_disconnect(revoke_token=True, message="Disconnected from laptop."),
                loop,
            )
        else:
            agent.auth.revoke_session()
            agent.release_all_inputs()

    def _new_pin() -> str:
        new_pin = agent.auth.rotate_pin()
        loop = loop_holder.get("loop")
        if loop and not loop.is_closed():
            asyncio.run_coroutine_threadsafe(
                agent.force_disconnect(
                    revoke_token=False,
                    message="PIN changed on laptop. Enter the new PIN.",
                ),
                loop,
            )
        return new_pin

    def _forget_all() -> int:
        loop = loop_holder.get("loop")
        if loop and not loop.is_closed():
            fut = asyncio.run_coroutine_threadsafe(agent.forget_all_devices(), loop)
            try:
                return int(fut.result(timeout=1.5))
            except Exception:
                return agent.auth.forget_all_devices()
        return agent.auth.forget_all_devices()

    def _set_autostart(desired: bool) -> bool:
        set_autostart_enabled(desired)
        actual = is_autostart_enabled()
        win = window_holder.get("window")
        if win is not None:
            win.push_event(UIEvent(kind="autostart", autostart_enabled=actual))
        return actual

    def _toggle_autostart_from_tray() -> bool:
        return _set_autostart(not is_autostart_enabled())

    def _copy_to_clipboard(text: str, label: str) -> None:
        copied = False
        try:
            copied = agent.keys.set_clipboard(text)
        except Exception:
            copied = False
        win = window_holder.get("window")
        if win is not None and copied:
            win.push_event(UIEvent(kind="notice", message=f"Copied {label} to clipboard."))

    def _open_downloads() -> None:
        agent.files.open_download_dir()

    def _on_url_mode_change(use_https: bool) -> None:
        active_url_holder["url"] = (
            https_url if (use_https and https_url) else http_url
        )

    def _stop() -> None:
        tray_inst = tray_holder.get("tray")
        if tray_inst is not None:
            tray_inst.stop()
        loop = loop_holder.get("loop")
        if loop and not loop.is_closed():
            fut = asyncio.run_coroutine_threadsafe(
                agent.force_disconnect(revoke_token=True, message="Agent stopped."),
                loop,
            )
            try:
                fut.result(timeout=1.0)
            except Exception:
                pass
        agent.scheduler.cancel()
        agent.release_all_inputs()
        for srv in servers:
            srv.should_exit = True
        server_thread.join(timeout=2.0)

    def _show_window() -> None:
        win = window_holder.get("window")
        if win is not None:
            win.show_window()

    def _quit_from_tray() -> None:
        win = window_holder.get("window")
        if win is not None:
            win.request_quit()
        else:
            _stop()

    def _apply_update(download_url: str) -> None:
        def _worker() -> None:
            win = window_holder.get("window")

            def _on_prog(pct: int) -> None:
                if win is not None:
                    win.push_event(
                        UIEvent(
                            kind="update_progress",
                            update_progress=pct,
                            message=f"Downloading update… {pct}%",
                        )
                    )

            ok, msg = agent.updates.apply_windows_update(
                download_url,
                on_progress=_on_prog,
            )
            if ok:
                if win is not None:
                    win.push_event(UIEvent(kind="notice", message=msg))
                    win.request_quit()
            else:
                if win is not None:
                    win.push_event(
                        UIEvent(
                            kind="update_progress",
                            update_progress=None,
                            message=msg,
                        )
                    )

        threading.Thread(target=_worker, daemon=True).start()

    tray = TrayController(
        on_show=_show_window,
        on_copy_url=lambda: _copy_to_clipboard(active_url_holder["url"], "URL"),
        on_copy_pin=lambda: _copy_to_clipboard(agent.auth.pin, "PIN"),
        on_disconnect=_disconnect,
        on_open_downloads=_open_downloads,
        on_toggle_autostart=_toggle_autostart_from_tray,
        is_autostart_enabled=is_autostart_enabled,
        is_autostart_supported=is_autostart_supported,
        on_quit=_quit_from_tray,
    )
    tray_started = tray.start()
    tray_holder["tray"] = tray
    if tray_started:
        agent.notifier.set_toast_handler(tray.notify)

    def _on_active_url_change(new_url: str) -> None:
        active_url_holder["url"] = new_url

    def _refresh_endpoints() -> list[dict[str, str]]:
        return list_local_network_endpoints(
            port,
            resolved_tls_port if tls_cert is not None else None,
        )

    initial_endpoints = _refresh_endpoints()

    window = AgentWindow(
        url=http_url,
        https_url=https_url,
        tls_fingerprint=tls_cert.fingerprint if tls_cert is not None else "",
        initial_prefer_https=prefer_https,
        initial_pin=agent.auth.pin,
        initial_devices=[d.name for d in agent.auth.paired_devices],
        initial_endpoints=initial_endpoints,
        autostart_supported=is_autostart_supported(),
        initial_autostart=is_autostart_enabled(),
        minimize_to_tray=tray_started,
        start_minimized=start_minimized and tray_started,
        on_url_mode_change=_on_url_mode_change,
        on_active_url_change=_on_active_url_change,
        on_refresh_endpoints=_refresh_endpoints,
        on_open_downloads=_open_downloads,
        on_disconnect=_disconnect,
        on_new_pin=_new_pin,
        on_forget_all=_forget_all,
        on_toggle_autostart=_set_autostart,
        on_apply_update=_apply_update,
        on_stop=_stop,
    )
    window_holder["window"] = window

    def _dispatch_ui_event(event: UIEvent) -> None:
        window.push_event(event)
        if tray_started:
            if event.kind == "connected":
                label = event.device_name or event.client_ip
                tray.set_status(connected=True, label=label)
            elif event.kind == "disconnected":
                tray.set_status(connected=False)

    agent.set_ui_callback(_dispatch_ui_event)
    if port_busy:
        window.push_event(
            UIEvent(
                kind="notice",
                message=(
                    f"Port {port} is already in use by an older Digital Keyboard! "
                    "Close older copies in Task Manager (or run: taskkill /F /IM DigitalKeyboard*.exe)."
                ),
            )
        )

    def _check_updates_in_background() -> None:
        try:
            info = agent.updates.check()
            if info.get("ok") and info.get("update_available") and info.get("download_url"):
                latest = str(info.get("latest_version") or "")
                window.push_event(
                    UIEvent(
                        kind="update_available",
                        update_version=latest,
                        update_url=str(info["download_url"]),
                    )
                )
                if tray_started:
                    tray.notify(
                        "Digital Keyboard Update Ready",
                        f"Version v{latest} is ready. Open Digital Keyboard and click Update Now.",
                    )
        except Exception:
            pass

    threading.Thread(target=_check_updates_in_background, daemon=True).start()
    try:
        window.run()
    finally:
        tray.stop()
        agent.scheduler.cancel()
        agent.release_all_inputs()
        for srv in servers:
            srv.should_exit = True


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Digital Keyboard laptop agent")
    parser.add_argument(
        "--host",
        default=os.environ.get("HOST", DEFAULT_HOST),
        help=f"Bind address (default: {DEFAULT_HOST})",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("PORT", str(DEFAULT_PORT))),
        help=f"HTTP port to listen on (default: {DEFAULT_PORT})",
    )
    parser.add_argument(
        "--tls-port",
        type=int,
        default=None,
        help="HTTPS/WSS port to listen on (default: HTTP port + 1)",
    )
    parser.add_argument(
        "--https",
        action="store_true",
        help="Show the encrypted HTTPS QR code by default on startup",
    )
    parser.add_argument(
        "--no-https",
        action="store_true",
        help="Disable the local HTTPS/WSS listener",
    )
    parser.add_argument(
        "--headless",
        action="store_true",
        help="Run in terminal mode without opening the desktop window",
    )
    parser.add_argument(
        "--minimized",
        action="store_true",
        help="Start hidden in the system tray (Windows GUI mode)",
    )
    return parser.parse_args()


# Default ASGI app instance for uvicorn CLI / testing
controller = AgentController()
app = create_app(controller)


if __name__ == "__main__":
    _ensure_stdio_for_windowed_exe()
    args = parse_args()
    enable_https = not args.no_https
    tls_port = args.tls_port if args.tls_port is not None else args.port + 1
    use_gui = (not args.headless) and _can_launch_gui()
    if use_gui:
        run_with_gui(
            controller,
            app,
            args.host,
            args.port,
            tls_port=tls_port,
            enable_https=enable_https,
            prefer_https=args.https,
            start_minimized=args.minimized,
        )
    else:
        lan_ip = get_lan_ip()
        tls_cert = _prepare_tls(lan_ip, enable_https)
        https_url = f"https://{lan_ip}:{tls_port}" if tls_cert is not None else None
        controller.set_tls_port(tls_port if tls_cert is not None else None)
        controller.cast.set_http_port(args.port)
        print_startup_banner(
            args.host,
            args.port,
            controller.auth.pin,
            https_url=https_url,
            prefer_https=args.https,
            tls_fingerprint=tls_cert.fingerprint if tls_cert is not None else "",
        )
        servers = _create_uvicorn_servers(
            app,
            args.host,
            args.port,
            tls_port=tls_port if tls_cert is not None else None,
            tls_cert=tls_cert,
            log_level="info",
            disable_log_config=getattr(sys, "frozen", False),
        )
        try:
            asyncio.run(_serve_all(servers))
        finally:
            controller.scheduler.cancel()
            controller.release_all_inputs()
