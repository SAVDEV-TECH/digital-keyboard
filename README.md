# Digital Keyboard

Turn any phone into a full Wi-Fi keyboard, trackpad, live screen viewer, two-way file bridge, app/link launcher, streaming remote, numpad, macro pad, clipboard bridge, presentation clicker, and laptop monitor for your Windows PC — no phone app install, no internet needed, and no Node.js or Python needed when running the packaged `.exe`.

## Quick Start (Recommended — Standalone Windows `.exe`)

1. Download **`DigitalKeyboard.exe`** from the [Releases](https://github.com/SAVDEV-TECH/digital-keyboard/releases) page.
2. Double-click **`DigitalKeyboard.exe`** on your Windows laptop.
3. If Windows Defender Firewall prompts you on first run, allow access on **Private networks** only (leave Public networks unchecked).
4. A dark window opens showing a **QR code** and a fresh **6-digit PIN**.
5. Make sure your phone and laptop are on the **same Wi-Fi network** (or connect your laptop to your phone's hotspot).
6. Scan the QR code with your phone camera, enter the 6-digit PIN, and leave **Remember this phone** checked so you won't need to re-enter the PIN next time.

---

## Features

- **Pairing, Per-Device Management & Encrypted HTTPS/WSS Mode**
  - Random 6-digit PIN with 60-second lockout after 5 wrong attempts; SHA-256 hashed remembered device tokens stored in `%APPDATA%\DigitalKeyboard\paired_devices.json`.
  - **Per-device management (v4):** Rename or revoke any individual remembered phone directly from **More → Prefs** without wiping your other trusted devices.
  - **Encrypted HTTPS / WSS mode:** Auto-generates a local self-signed ECDSA TLS certificate on port `8766` alongside HTTP (`8765`). Toggle **Encrypted HTTPS / WSS QR** in the laptop window for encrypted typing on shared Wi-Fi.
  - **Privacy Boss Key (v4):** 1-tap `🛡` shield in the phone header (or **More → System**) immediately releases held keys, mutes system audio, and hides all windows (`Win+D`) or locks the laptop.
- **Start with Windows & System Tray**
  - Closing the laptop window minimizes quietly to the system tray with a live connection status dot, quick URL/PIN copy, Downloads folder shortcut, and **Start with Windows (`--minimized`)**.
- **Type, Keys, Shortcuts & Trackpad Tabs**
  - Live Unicode-aware typing + Compose mode (with password masking), **🎤 Voice dictation**, 1-tap currency/symbol/emoji strip (`₦`, `$`, `€`, `£`, `¥`, arrows, emoji), holdable modifiers, `F1`–`F12`, 12 one-tap Windows shortcuts, and multi-touch trackpad (speed slider, Drag Lock, natural/classic scroll, tap-to-click toggle).
- **More Tab (10 Built-in Tools)**
  - **Media (v4 Streaming & Browser Remotes):** Switch between **System** media keys, **YouTube** (`J`/`K`/`L`, Fullscreen, Theater, Captions, Speed `−`/`+`), **Video/VLC** (Netflix/VLC seek, Skip Intro, Fullscreen), and **Browser** (Back/Forward/Reload, Tab switcher, Address bar, Zoom `−`/`100%`/`+`), plus an always-on Master Volume bar.
  - **Screen (v4):** Live refreshable laptop screen viewer (`Manual`, `2s`, or `Live 1s`) with tap-to-click (**Click**, **2× Click**, **Right Click**, or **Move** anywhere on the laptop display).
  - **Files (v4 Two-Way Bridge):**
    - **Phone → Laptop:** Upload photos, videos, or any file (up to 100 MB each) into `Downloads\DigitalKeyboard` with live progress bars.
    - **Laptop → Phone:** Sandboxed file browser for `Received`, `Downloads`, `Desktop`, `Documents`, and `Pictures` with 1-tap file downloads straight to your phone.
  - **Apps (v4):** Paste any link (`youtube.com`, `https://...`) to open it in your laptop browser, or 1-tap launch allowlisted Windows apps (Browser, File Explorer, Notepad, Calculator, Terminal, Task Manager, Settings, Paint, VS Code, Snipping Tool).
  - **Num:** Large calculator/spreadsheet numpad (`0–9`, `00`, `.`, `+ − × ÷ = ( )`, `Tab`, `Shift+Tab`, repeatable `⌫`, `Enter`).
  - **Clip:** Two-way clipboard sync (Phone → Laptop with optional `Ctrl+V` paste, and Laptop → Phone with HTTP fallback).
  - **Macro:** Create, edit, and delete one-tap text snippets (with optional auto-Enter) or custom keyboard shortcuts.
  - **Slides:** Oversized Next/Previous presentation remote (`F5`, `Shift+F5`, Blank `B`, End `Esc`, Full Screen mode).
  - **System (v4 Live Laptop Monitor):** Live **Battery % & charging state**, **CPU %**, **RAM usage**, and **Active window title** (plus a live battery badge in the phone header), **Privacy Boss Key**, Window snapping, Screen Brightness, and confirmed Power Controls (Lock, Sleep, Restart, Shut Down with 5s Abort).
  - **Prefs:** **Dark / AMOLED / Light** themes, haptics toggle, trackpad natural scroll & tap-to-click toggles, and per-device Remembered Phones management.

---

## Project Structure

```text
digital-keyboard/
├── agent/
│   ├── main.py                  # FastAPI + WebSocket + dual HTTP/HTTPS server + REST APIs
│   ├── auth.py                  # 6-digit PIN, lockout, SHA-256 hashed remembered phones + rename/revoke
│   ├── autostart.py             # Windows HKCU Run registry startup registration (--minimized)
│   ├── files.py                 # Authenticated Phone->Laptop uploads & sandboxed Laptop->Phone browser
│   ├── keys.py                  # Allowlisted pynput keyboard, media/zoom keys, Win32 clipboard sync
│   ├── launcher.py              # Safe http(s) URL opener & allowlisted Windows app launcher
│   ├── monitor.py               # Zero-dependency Win32 battery, CPU, RAM & active window monitor
│   ├── mouse.py                 # Relative trackpad + absolute screen tap-to-click controller
│   ├── screen.py                # Scaled JPEG screen capture via PIL.ImageGrab + norm coordinate map
│   ├── system_ctrl.py           # Safe Windows power (lock/sleep/restart/shutdown) & WMI brightness
│   ├── tls.py                   # Auto-generated local ECDSA TLS certificate for HTTPS/WSS mode
│   ├── tray.py                  # Windows system tray icon & menu via pystray
│   ├── ui.py                    # Tkinter desktop window (QR, HTTPS toggle, PIN, devices, downloads)
│   ├── digital-keyboard.spec    # PyInstaller single-file .exe spec bundling web/out
│   ├── requirements.txt
│   └── tests/test_agent.py      # Pytest unit & WebSocket/HTTP integration tests
├── web/
│   ├── app/                     # Next.js App Router (static export -> web/out, Dark/AMOLED/Light themes)
│   ├── components/              # PinGate, TypeTab, KeysTab, ShortcutsTab, TrackpadTab, MoreTab + 10 panels
│   ├── lib/                     # protocol.ts, socket.ts, settings.ts, textDiff.ts, macros.ts, hooks
│   ├── public/                  # manifest.webmanifest, icon-192.png, icon-512.png
│   └── next.config.ts
├── scripts/build_windows.ps1    # Local Windows build & packaging script
└── .github/workflows/build-windows.yml
```
