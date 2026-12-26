from __future__ import annotations

import argparse
import os
import socket
import sys
from pathlib import Path

import qrcode
import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles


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

    # Compact Unicode half-block rendering (two QR rows per terminal line)
    for row_idx in range(0, len(matrix), 2):
        top = matrix[row_idx]
        bottom = matrix[row_idx + 1] if row_idx + 1 < len(matrix) else [False] * len(top)
        chars: list[str] = []
        for t, b in zip(top, bottom):
            # Invert for dark terminals: white quiet zone/modules, dark data modules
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
        encoding = sys.stdout.encoding or "utf-8"
        unicode_qr.encode(encoding)
        return unicode_qr
    except UnicodeEncodeError:
        # Pure ASCII fallback for legacy Windows code pages (e.g. cp1252)
        ascii_lines = [
            "".join("  " if cell else "##" for cell in row)
            for row in matrix
        ]
        return "\n".join(ascii_lines)


def create_app() -> FastAPI:
    app = FastAPI(title="Digital Keyboard Agent", version="0.1.0")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["GET"],
        allow_headers=["*"],
    )

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {
            "status": "ok",
            "hostname": socket.gethostname(),
        }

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
                "<!doctype html><html><body style='font-family:sans-serif;background:#0a0a0a;color:#e5e5e5;padding:2rem'>"
                "<h1>Digital Keyboard Agent</h1>"
                "<p>Static web UI not found at <code>web/out</code>.</p>"
                "<p>Run <code>npm run build</code> inside <code>web/</code> to build the static export, "
                "or run <code>npm run dev -- --hostname 0.0.0.0</code> for development.</p>"
                "</body></html>"
            )

    return app


app = create_app()


def print_startup_banner(host: str, port: int) -> None:
    lan_ip = get_lan_ip()
    url = f"http://{lan_ip}:{port}"
    web_out_dir = get_web_out_dir()
    has_static_build = web_out_dir.is_dir() and (web_out_dir / "index.html").is_file()

    print("=" * 56)
    print("  Digital Keyboard Agent (Phase 1)")
    print("=" * 56)
    print(f"  Laptop   : {socket.gethostname()}")
    print(f"  LAN IP   : {lan_ip}")
    print(f"  Bind     : {host}:{port}")
    print(f"  Open URL : {url}")
    if has_static_build:
        print(f"  Web UI   : Serving static export from {web_out_dir}")
    else:
        print("  Web UI   : web/out not built yet (dev mode)")
        print(f"  Dev URL  : http://{lan_ip}:3000")
    print("=" * 56)
    print("  Scan this QR code with your phone on the same Wi-Fi:\n")
    print(render_qr_text(url))
    print("\n" + "=" * 56)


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
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    print_startup_banner(args.host, args.port)
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")
