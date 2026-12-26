from __future__ import annotations

import argparse
import asyncio
import json
import os
import socket
import sys
import threading
from pathlib import Path
from typing import Any, Callable

import qrcode
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

# Support running both as `python agent/main.py` and as `from agent.main import ...`
_AGENT_DIR = Path(__file__).resolve().parent
if str(_AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(_AGENT_DIR))

from auth import AuthManager  # noqa: E402
from keys import KeyController  # noqa: E402
from mouse import MouseController  # noqa: E402
from ui import UIEvent  # noqa: E402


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
    """Coordinates auth, single active phone connection, and input safety."""

    def __init__(
        self,
        *,
        auth: AuthManager | None = None,
        keys: KeyController | None = None,
        mouse: MouseController | None = None,
        on_ui_event: Callable[[UIEvent], None] | None = None,
    ) -> None:
        self.auth = auth or AuthManager()
        self.keys = keys or KeyController()
        self.mouse = mouse or MouseController()
        self._on_ui_event = on_ui_event
        self._active_ws: WebSocket | None = None
        self._active_ip: str = ""
        self._lock = asyncio.Lock()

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

    @property
    def active_client_ip(self) -> str:
        return self._active_ip

    @property
    def is_connected(self) -> bool:
        return self._active_ws is not None

    async def activate_connection(
        self,
        ws: WebSocket,
        client_ip: str,
        *,
        via_pin: bool,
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

        if previous_ws is not None:
            self.release_all_inputs()
            try:
                await previous_ws.send_json(
                    {
                        "type": "notice",
                        "code": "kicked",
                        "message": "Disconnected because another phone paired.",
                    }
                )
            except Exception:
                pass
            try:
                await previous_ws.close(code=4001, reason="Replaced by another phone")
            except Exception:
                pass

        notice = ""
        if kicked_previous and via_pin:
            notice = f"New phone ({client_ip}) paired; disconnected previous phone ({previous_ip})."
            print(f"[notice] {notice}")

        self.emit_ui(UIEvent(kind="connected", client_ip=client_ip, message=notice))
        return kicked_previous

    async def deactivate_connection(self, ws: WebSocket) -> None:
        """Clean up when the active WebSocket closes."""
        was_active = False
        async with self._lock:
            if self._active_ws is ws:
                self._active_ws = None
                self._active_ip = ""
                was_active = True

        if was_active:
            self.release_all_inputs()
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

        if revoke_token:
            self.auth.revoke_session()
        self.release_all_inputs()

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

    def handle_authenticated_message(self, payload: dict[str, Any]) -> dict[str, Any] | None:
        """Execute a validated input command. Returns reply dict only for ping/error."""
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

            if msg_type == "scroll":
                dx = payload.get("dx", 0)
                dy = payload.get("dy", 0)
                if not isinstance(dx, (int, float)) or not isinstance(dy, (int, float)):
                    raise ValueError("scroll dx/dy must be numbers")
                self.mouse.scroll(dx, dy)
                return None

            return {"type": "error", "message": f"Unknown message type: {msg_type!r}"}
        except ValueError as exc:
            return {"type": "error", "message": str(exc)}


def create_app(controller: AgentController | None = None) -> FastAPI:
    agent = controller or AgentController()
    app = FastAPI(title="Digital Keyboard Agent", version="1.0.0")
    app.state.controller = agent

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["GET"],
        allow_headers=["*"],
    )

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "status": "ok",
            "hostname": socket.gethostname(),
            "connected": agent.is_connected,
        }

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

                    if isinstance(token, str) and token:
                        outcome = agent.auth.verify_token(token)
                    elif isinstance(pin, str):
                        outcome = agent.auth.verify_pin(pin)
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
                        )
                        await ws.send_json(
                            {
                                "type": "auth_result",
                                "ok": True,
                                "token": outcome.token,
                                "hostname": socket.gethostname(),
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


def print_startup_banner(host: str, port: int, pin: str) -> None:
    lan_ip = get_lan_ip()
    url = f"http://{lan_ip}:{port}"
    web_out_dir = get_web_out_dir()
    has_static_build = web_out_dir.is_dir() and (web_out_dir / "index.html").is_file()
    formatted_pin = f"{pin[:3]} {pin[3:]}"

    print("=" * 56)
    print("  Digital Keyboard Agent")
    print("=" * 56)
    print(f"  Laptop   : {socket.gethostname()}")
    print(f"  LAN IP   : {lan_ip}")
    print(f"  Bind     : {host}:{port}")
    print(f"  Open URL : {url}")
    print(f"  PIN      : {formatted_pin}")
    if has_static_build:
        print(f"  Web UI   : Serving static export from {web_out_dir}")
    else:
        print("  Web UI   : web/out not built yet (dev mode)")
        print(f"  Dev URL  : http://{lan_ip}:3000")
    print("=" * 56)
    print("  Scan this QR code with your phone on the same Wi-Fi:\n")
    print(render_qr_text(url))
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


def run_with_gui(agent: AgentController, app: FastAPI, host: str, port: int) -> None:
    from ui import AgentWindow

    _ensure_stdio_for_windowed_exe()
    lan_ip = get_lan_ip()
    url = f"http://{lan_ip}:{port}"

    loop_holder: dict[str, asyncio.AbstractEventLoop] = {}
    config = uvicorn.Config(
        app,
        host=host,
        port=port,
        log_level="warning",
        log_config=None,
    )
    server = uvicorn.Server(config)

    def _serve() -> None:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop_holder["loop"] = loop
        try:
            loop.run_until_complete(server.serve())
        finally:
            loop.close()

    server_thread = threading.Thread(target=_serve, daemon=True)
    server_thread.start()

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

    def _stop() -> None:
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
        agent.release_all_inputs()
        server.should_exit = True
        server_thread.join(timeout=2.0)

    window = AgentWindow(
        url=url,
        initial_pin=agent.auth.pin,
        on_disconnect=_disconnect,
        on_new_pin=_new_pin,
        on_stop=_stop,
    )
    agent.set_ui_callback(window.push_event)
    try:
        window.run()
    finally:
        agent.release_all_inputs()
        server.should_exit = True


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
        help=f"Port to listen on (default: {DEFAULT_PORT})",
    )
    parser.add_argument(
        "--headless",
        action="store_true",
        help="Run in terminal mode without opening the desktop window",
    )
    return parser.parse_args()


# Default ASGI app instance for uvicorn CLI / testing
controller = AgentController()
app = create_app(controller)


if __name__ == "__main__":
    _ensure_stdio_for_windowed_exe()
    args = parse_args()
    use_gui = (not args.headless) and _can_launch_gui()
    if use_gui:
        run_with_gui(controller, app, args.host, args.port)
    else:
        print_startup_banner(args.host, args.port, controller.auth.pin)
        uvicorn_kwargs: dict[str, Any] = {
            "host": args.host,
            "port": args.port,
            "log_level": "info",
        }
        if getattr(sys, "frozen", False):
            uvicorn_kwargs["log_config"] = None
        try:
            uvicorn.run(app, **uvicorn_kwargs)
        finally:
            controller.release_all_inputs()
