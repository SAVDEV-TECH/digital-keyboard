# -*- mode: python ; coding: utf-8 -*-
from pathlib import Path

ROOT_DIR = Path(SPECPATH).resolve().parent
WEB_OUT_DIR = ROOT_DIR / "web" / "out"

if not (WEB_OUT_DIR / "index.html").is_file():
    raise SystemExit(
        f"Static web export not found at {WEB_OUT_DIR}. "
        "Run 'npm run build' in web/ before running PyInstaller."
    )

hiddenimports = [
    "audio",
    "auth",
    "autostart",
    "cast",
    "files",
    "keys",
    "launcher",
    "monitor",
    "mouse",
    "notify",
    "scheduler",
    "screen",
    "system_ctrl",
    "tls",
    "tray",
    "ui",
    "updates",
    "cryptography",
    "cryptography.x509",
    "cryptography.hazmat.backends.openssl",
    "cryptography.hazmat.primitives.asymmetric.ec",
    "uvicorn.logging",
    "uvicorn.loops",
    "uvicorn.loops.auto",
    "uvicorn.loops.asyncio",
    "uvicorn.protocols",
    "uvicorn.protocols.http",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.http.h11_impl",
    "uvicorn.protocols.websockets",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.protocols.websockets.websockets_impl",
    "uvicorn.protocols.websockets.wsproto_impl",
    "uvicorn.lifespan",
    "uvicorn.lifespan.on",
    "uvicorn.lifespan.off",
    "websockets",
    "websockets.legacy",
    "websockets.legacy.server",
    "anyio._backends._asyncio",
    "pynput.keyboard._win32",
    "pynput.mouse._win32",
    "pystray",
    "pystray._win32",
    "pystray._util.win32",
    "PIL.ImageGrab",
    "PIL._tkinter_finder",
]

a = Analysis(
    [str(Path(SPECPATH) / "main.py")],
    pathex=[str(Path(SPECPATH))],
    binaries=[],
    datas=[(str(WEB_OUT_DIR), "web/out")],
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name="DigitalKeyboard",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
