# Digital Keyboard

Turn any phone into a full Wi-Fi keyboard, trackpad, media remote, macro pad, clipboard bridge, and presentation clicker for your Windows laptop — no phone app install, no internet needed, and no Node.js or Python needed when running the packaged `.exe`.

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

- **PIN Pairing, Remembered Phones & Security**
  - Fresh random 6-digit PIN every time the agent starts; locks pairing for 60 seconds after 5 wrong PIN attempts.
  - **Remember paired phones (v2):** Check **Remember this phone** to store a SHA-256 hashed device token in `%APPDATA%\DigitalKeyboard\paired_devices.json` so your phone reconnects automatically across agent restarts without retyping the PIN.
  - Desktop window shows remembered phones and includes a **Forget all** button to revoke all saved devices immediately.
  - Only **one phone** can control the laptop at a time — if a second phone connects, the first is disconnected with a notice.
  - All held modifier keys and mouse buttons are released automatically on disconnect or agent stop.
- **Start with Windows & System Tray (v2)**
  - Closing the desktop window minimizes the agent quietly to the **Windows system tray** with a live connection status dot.
  - Right-click the tray icon to **Show**, **Copy URL**, **Copy PIN**, **Disconnect Phone**, toggle **Start with Windows** (`HKCU\...\Run` with `--minimized`), or **Quit**.
- **Type Tab**
  - **Live mode:** Unicode-aware text diff (`web/lib/textDiff.ts`) so phone autocorrect, swipe typing, emoji, and symbols like `₦` stay in sync with your laptop.
  - **Compose mode:** Type a full sentence or masked password first, then tap **Send to Laptop**.
  - Quick row with `Esc`, `Tab`, holdable `Ctrl` / `Alt`, repeatable `⌫` Backspace, `Enter`, and repeatable arrow keys (~12 repeats/sec when held).
- **Keys Tab**
  - Holdable modifiers (`Ctrl`, `Alt`, `Shift`, `Win`), `F1`–`F12`, navigation/system keys (`Ins`, `Del`, `Home`, `End`, `PgUp`, `PgDn`, `PrtSc`, `Caps`, `Space`, `Enter`), and repeatable arrows.
- **Shortcuts Tab**
  - One-tap buttons for **Copy**, **Paste**, **Cut**, **Undo**, **Redo**, **Save**, **Select All**, **Find**, **Alt+Tab**, **Task View**, **Show Desktop**, and **Lock Screen**.
- **Trackpad Tab**
  - Drag to move, tap to click, double-tap to double-click, long-press or two-finger tap to right-click, two-finger drag to scroll, adjustable speed slider, **Drag Lock** toggle, and dedicated Left/Right click buttons.
- **More Tab (v2)**
  - **Media:** Large **Play / Pause**, **Previous / Next track**, **Mute**, and press-and-hold **Volume − / +** controls.
  - **Macros:** Create, edit, and delete one-tap custom buttons for text snippets (email address, boilerplate replies, code snippets, with optional auto-Enter) or custom keyboard shortcuts — saved in your phone browser.
  - **Clipboard Sync:** Push text from phone → laptop clipboard (with optional immediate `Ctrl+V` paste) and fetch text from laptop → phone with one-tap copy (includes a fallback for plain HTTP LAN URLs).
  - **Slides (Presentation Mode):** Huge thumb-friendly **Next Slide** and **Previous Slide** buttons, **Start (F5)**, **From Current (Shift+F5)**, **Blank (B)**, **End (Esc)**, Arrow vs. PgUp/PgDn toggle, and a **Full Screen** clicker overlay.

---

## Edge Cases & Good to Know

- **Admin windows & UAC prompts:** Windows blocks synthetic keystrokes into elevated (Run as Administrator) programs and UAC prompts unless `DigitalKeyboard.exe` is also run as Administrator. This is a Windows security rule, not a bug.
- **Special characters & emoji (`₦`, accents, emoji):** Typing characters outside basic ASCII automatically falls back to copying UTF-16 text to the Windows clipboard and sending `Ctrl+V`.
- **Phone clipboard over HTTP:** Mobile browsers sometimes restrict automatic clipboard API reads/writes on plain `http://` LAN URLs. The **Clipboard** panel includes a selectable preview box and `execCommand` fallback so copying always works cleanly.
- **Phone hotspot mode (no Wi-Fi / no internet):** Turn on your phone's hotspot, connect your laptop to it, launch `DigitalKeyboard.exe`, scan the QR code, and pair as usual.
- **Public Wi-Fi warning:** Traffic is unencrypted HTTP/WebSocket on your local network. Your PIN prevents unauthorized control, but avoid typing sensitive passwords on shared cafe/office Wi-Fi.
- **Games:** Some full-screen games ignore OS-injected input.

---

## Project Structure

```text
digital-keyboard/
├── agent/
│   ├── main.py                  # FastAPI + WebSocket server, static UI host, GUI/tray/headless runner
│   ├── auth.py                  # 6-digit PIN, 5-attempt 60s lockout, persistent hashed paired phones
│   ├── autostart.py             # Windows HKCU Run registry startup registration (--minimized)
│   ├── keys.py                  # Allowlisted pynput keyboard + media keys + Win32 clipboard sync
│   ├── mouse.py                 # Relative mouse movement, clicks/drag, scroll
│   ├── tray.py                  # Windows system tray icon & menu via pystray
│   ├── ui.py                    # Tkinter desktop window (QR, PIN, remembered phones, autostart, tray)
│   ├── digital-keyboard.spec    # PyInstaller single-file .exe spec bundling web/out
│   ├── requirements.txt
│   └── tests/test_agent.py      # Pytest unit & WebSocket integration tests
├── web/
│   ├── app/                     # Next.js App Router (static export -> web/out)
│   ├── components/              # PinGate, TypeTab, KeysTab, ShortcutsTab, TrackpadTab, MoreTab + V2 panels
│   ├── lib/                     # protocol.ts, socket.ts, textDiff.ts, macros.ts, useRepeatAction.ts, useWakeLock.ts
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
