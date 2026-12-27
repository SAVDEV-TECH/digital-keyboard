# Digital Keyboard

Turn any phone into a full Wi-Fi keyboard, trackpad, media remote, numpad, file sender, macro pad, clipboard bridge, presentation clicker, and system remote for your Windows laptop — no phone app install, no internet needed, and no Node.js or Python needed when running the packaged `.exe`.

## Quick Start (Recommended — Standalone Windows `.exe`)

1. Download **`DigitalKeyboard.exe`** from the [Releases](https://github.com/SAVDEV-TECH/digital-keyboard/releases) page (or from the latest **Build Windows Executable** GitHub Actions run artifact).
2. Double-click **`DigitalKeyboard.exe`** on your Windows laptop.
3. If Windows Defender Firewall prompts you on first run, allow access on **Private networks** only (leave Public networks unchecked).
4. A dark window opens showing a **QR code** and a fresh **6-digit PIN**.
5. Make sure your phone and laptop are on the **same Wi-Fi network** (or connect your laptop to your phone's hotspot).
6. Scan the QR code with your phone camera, enter the 6-digit PIN, and leave **Remember this phone** checked so you won't need to re-enter the PIN next time.

> **Tip:** Add the page to your phone's home screen from your browser menu for one-tap access, and enable **Start with Windows** in the laptop window or system tray so your laptop is always ready.

---

## Features

- **PIN Pairing, Remembered Phones & Encrypted HTTPS/WSS Mode (v3)**
  - Fresh random 6-digit PIN every time the agent starts; locks pairing for 60 seconds after 5 wrong PIN attempts.
  - **Remember paired phones:** Stores SHA-256 hashed device tokens in `%APPDATA%\DigitalKeyboard\paired_devices.json` so trusted phones reconnect across restarts without re-entering the PIN. Revoke anytime with **Forget all**.
  - **Encrypted HTTPS / WSS mode (v3):** Auto-generates a local self-signed ECDSA TLS certificate for your laptop's LAN IP and listens on port `8766` alongside HTTP (`8765`). Check **Encrypted HTTPS / WSS QR (shared Wi-Fi)** in the desktop window to switch the QR code to `https://` for encrypted typing, native browser clipboard API, and microphone dictation (tap *Advanced → Proceed* once on your phone).
  - Only **one phone** can control the laptop at a time, and all held keys/mouse buttons are released automatically on disconnect, sleep/lock, or stop.
- **Start with Windows & System Tray**
  - Closing the desktop window minimizes quietly to the **Windows system tray** with a live connection status dot.
  - Right-click the tray icon to **Show**, **Copy URL**, **Copy PIN**, **Disconnect Phone**, **Open Downloads Folder**, toggle **Start with Windows** (`--minimized`), or **Quit**.
- **Type Tab (v3 Enhanced)**
  - **Live mode** (Unicode-aware text diff) & **Compose mode** (full sentence or masked password).
  - **Voice Dictation (`🎤 Voice`, v3):** Speak directly into your laptop using the browser Speech Recognition API.
  - **Quick Symbol & Currency Bar (v3):** One-tap strip for `₦`, `$`, `€`, `£`, `¥`, `°`, `±`, `×`, `÷`, arrows, and quick emoji.
  - Quick keys (`Esc`, `Tab`, holdable `Ctrl` / `Alt`, repeatable `⌫` Backspace, `Enter`, repeatable arrow keys).
- **Keys, Shortcuts & Trackpad Tabs**
  - Full holdable modifiers (`Ctrl`, `Alt`, `Shift`, `Win`), `F1`–`F12`, navigation/system keys, 12 one-tap Windows shortcuts, and a multi-touch trackpad with adjustable speed, **Drag Lock**, natural/classic scroll, and optional tap-to-click.
- **More Tab (8 Built-in Tools)**
  - **Media:** Play/Pause, Previous/Next track, Mute, and hold-to-repeat Volume −/+.
  - **Numpad (v3):** Large calculator/spreadsheet keypad (`0–9`, `00`, `.`, `+ − × ÷ = ( )`, `Tab`, `Shift+Tab`, repeatable `⌫`, `Enter`).
  - **Files (v3):** Send photos, videos, or any file (up to 100 MB each) from your phone directly to `Downloads\DigitalKeyboard` on your laptop with live upload progress bars.
  - **Clipboard:** Two-way clipboard sync (Phone → Laptop with optional `Ctrl+V` paste, and Laptop → Phone with HTTP fallback).
  - **Macros:** Create, edit, and delete one-tap text snippets (email, code, with optional auto-Enter) or custom keyboard shortcuts.
  - **Slides:** Oversized Next/Previous presentation remote with `F5`, `Shift+F5`, Blank (`B`), End (`Esc`), and Full Screen mode.
  - **System (v3):** Window snapping (**Snap Left / Right / Maximize / Minimize**), **Screen Brightness** (`−10%`, `+10%`, `25/50/75/100%`), and confirmed **Power Controls** (**Lock**, **Sleep**, **Restart**, **Shut Down** with 5-second Abort).
  - **Settings (v3):** Switch between **Dark**, **AMOLED**, and **Light** themes, toggle haptic vibration, switch natural vs. classic trackpad scrolling, toggle tap-to-click, and view connection security.

---

## Edge Cases & Good to Know

- **Admin windows & UAC prompts:** Windows blocks synthetic keystrokes into elevated (Run as Administrator) programs and UAC prompts unless `DigitalKeyboard.exe` is also run as Administrator.
- **HTTPS self-signed warning:** Local LAN certificates cannot be issued by a public CA. On first visit to the `https://` URL, tap **Advanced → Proceed** on your phone browser (you can match the short certificate fingerprint shown in the laptop window).
- **External monitors & brightness:** WMI brightness controls built-in laptop displays; external desktop monitors may report brightness control as unsupported.
- **Phone hotspot mode (no Wi-Fi / no internet):** Turn on your phone's hotspot, connect your laptop to it, launch `DigitalKeyboard.exe`, scan the QR code, and pair as usual.

---

## Project Structure

```text
digital-keyboard/
├── agent/
│   ├── main.py                  # FastAPI + WebSocket + dual HTTP/HTTPS server + upload endpoints
│   ├── auth.py                  # 6-digit PIN, 5-attempt 60s lockout, persistent hashed paired phones
│   ├── autostart.py             # Windows HKCU Run registry startup registration (--minimized)
│   ├── files.py                 # Authenticated streaming Phone -> Laptop file receiver
│   ├── keys.py                  # Allowlisted pynput keyboard + media keys + Win32 clipboard sync
│   ├── mouse.py                 # Relative mouse movement, clicks/drag, scroll
│   ├── system_ctrl.py           # Safe Windows power (lock/sleep/restart/shutdown) & WMI brightness
│   ├── tls.py                   # Auto-generated local ECDSA TLS certificate for HTTPS/WSS mode
│   ├── tray.py                  # Windows system tray icon & menu via pystray
│   ├── ui.py                    # Tkinter desktop window (QR, HTTPS toggle, PIN, remembered phones, downloads)
│   ├── digital-keyboard.spec    # PyInstaller single-file .exe spec bundling web/out
│   ├── requirements.txt
│   └── tests/test_agent.py      # Pytest unit & WebSocket/HTTP integration tests
├── web/
│   ├── app/                     # Next.js App Router (static export -> web/out, Dark/AMOLED/Light themes)
│   ├── components/              # PinGate, TypeTab, KeysTab, ShortcutsTab, TrackpadTab, MoreTab + 8 panels
│   ├── lib/                     # protocol.ts, socket.ts, settings.ts, textDiff.ts, macros.ts, hooks
│   ├── public/                  # manifest.webmanifest, icon-192.png, icon-512.png
│   └── next.config.ts
├── scripts/build_windows.ps1    # Local Windows build & packaging script
└── .github/workflows/build-windows.yml
```
