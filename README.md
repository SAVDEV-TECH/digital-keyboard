# Digital Keyboard

Turn any phone into a full Wi-Fi keyboard and trackpad for your Windows laptop — no phone app install, no internet needed, and no Node.js or Python needed when running the packaged `.exe`.

## Quick Start (Recommended — Standalone Windows `.exe`)

1. Download **`DigitalKeyboard.exe`** from the [Releases](https://github.com/SAVDEV-TECH/digital-keyboard/releases) page (or from the latest **Build Windows Executable** GitHub Actions run artifact).
2. Double-click **`DigitalKeyboard.exe`** on your Windows laptop.
3. If Windows Defender Firewall prompts you on first run, allow access on **Private networks** only (leave Public networks unchecked).
4. A dark window opens showing a **QR code** and a fresh **6-digit PIN**.
5. Make sure your phone and laptop are on the **same Wi-Fi network** (or connect your laptop to your phone's hotspot).
6. Scan the QR code with your phone camera, enter the 6-digit PIN, and start typing or moving the mouse immediately.

> **Tip:** Add the page to your phone's home screen from your browser menu for one-tap access.

---

## Features

- **PIN Pairing & Security**
  - Fresh random 6-digit PIN every time the agent starts.
  - Locks pairing for 60 seconds after 5 wrong PIN attempts.
  - Issues an in-memory session token so brief Wi-Fi drops or screen locks reconnect automatically without retyping the PIN (tokens expire when the agent closes).
  - Only **one phone** can control the laptop at a time — if a second phone pairs with the PIN, the first is disconnected with a notice.
  - All held modifier keys and mouse buttons are released automatically on disconnect or agent stop.
- **Type Tab**
  - **Live mode:** Uses a Unicode-aware text diff (`web/lib/textDiff.ts`) so phone autocorrect, swipe typing, emoji, and symbols like `₦` stay in sync with your laptop.
  - **Compose mode:** Type a full sentence or masked password first, then tap **Send to Laptop**.
  - Quick row with `Esc`, `Tab`, holdable `Ctrl` / `Alt`, repeatable `⌫` Backspace, `Enter`, and repeatable arrow keys (~12 repeats/sec when held).
- **Keys Tab**
  - Holdable modifiers (`Ctrl`, `Alt`, `Shift`, `Win`), `F1`–`F12`, navigation/system keys (`Ins`, `Del`, `Home`, `End`, `PgUp`, `PgDn`, `PrtSc`, `Caps`, `Space`, `Enter`), and repeatable arrows.
- **Shortcuts Tab**
  - One-tap buttons for **Copy**, **Paste**, **Cut**, **Undo**, **Redo**, **Save**, **Select All**, **Find**, **Alt+Tab**, **Task View**, **Show Desktop**, and **Lock Screen**.
- **Trackpad Tab**
  - Drag to move, tap to click, double-tap to double-click, long-press or two-finger tap to right-click, two-finger drag to scroll, adjustable speed slider, **Drag Lock** toggle, and dedicated Left/Right click buttons.

---

## Edge Cases & Good to Know

- **Admin windows & UAC prompts:** Windows blocks synthetic keystrokes into elevated (Run as Administrator) programs and UAC prompts unless `DigitalKeyboard.exe` is also run as Administrator. This is a Windows security rule, not a bug.
- **Special characters & emoji (`₦`, accents, emoji):** Typing characters outside basic ASCII automatically falls back to copying UTF-16 text to the Windows clipboard and sending `Ctrl+V`.
- **Phone hotspot mode (no Wi-Fi / no internet):** Turn on your phone's hotspot, connect your laptop to it, launch `DigitalKeyboard.exe`, scan the QR code, and pair as usual.
- **Public Wi-Fi warning:** Traffic is unencrypted HTTP/WebSocket on your local network in Version 1. Your PIN prevents unauthorized control, but avoid typing sensitive passwords on shared cafe/office Wi-Fi.
- **Games:** Some full-screen games ignore OS-injected input.

---

## Project Structure

```text
digital-keyboard/
├── agent/
│   ├── main.py                  # FastAPI + WebSocket server, static UI host, GUI/headless runner
│   ├── auth.py                  # 6-digit PIN, 5-attempt 60s lockout, in-memory session token
│   ├── keys.py                  # Allowlisted pynput keyboard control + Unicode clipboard fallback
│   ├── mouse.py                 # Relative mouse movement, clicks/drag, scroll
│   ├── ui.py                    # Tkinter desktop window (QR code, PIN, status, Disconnect, Stop)
│   ├── digital-keyboard.spec    # PyInstaller single-file .exe spec bundling web/out
│   ├── requirements.txt
│   └── tests/test_agent.py      # Pytest unit & WebSocket integration tests
├── web/
│   ├── app/                     # Next.js App Router (static export -> web/out)
│   ├── components/              # PinGate, TypeTab, KeysTab, ShortcutsTab, TrackpadTab
│   ├── lib/                     # protocol.ts, socket.ts, textDiff.ts, useRepeatAction.ts, useWakeLock.ts
│   ├── public/                  # manifest.webmanifest, icon-192.png, icon-512.png
│   └── next.config.ts
├── scripts/build_windows.ps1    # Local Windows build & packaging script
└── .github/workflows/build-windows.yml
```

---

## Local Development

### Run in dev mode (Next.js hot reload + Python agent)

1. Start the Python agent:
   ```powershell
   python -m venv agent\.venv
   agent\.venv\Scripts\pip install -r agent\requirements.txt
   agent\.venv\Scripts\python agent\main.py
   ```
2. Create `web/.env.local` (git-ignored, dev only) pointing to your laptop's LAN IP:
   ```env
   NEXT_PUBLIC_AGENT_WS=ws://<YOUR_LAPTOP_IP>:8765/ws
   ```
3. Start the Next.js dev server:
   ```powershell
   cd web
   npm install
   npm run dev -- --hostname 0.0.0.0
   ```
4. Open `http://<YOUR_LAPTOP_IP>:3000` on your phone.

### Build standalone Windows `.exe` locally

Remove `web/.env.local` if present (so the production build derives the WebSocket address dynamically from `window.location.host`), then run:

```powershell
.\scripts\build_windows.ps1
```

The standalone executable is generated at `dist\DigitalKeyboard.exe`.
