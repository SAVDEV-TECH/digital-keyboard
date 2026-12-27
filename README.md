# Digital Keyboard

Turn any phone into a full Wi-Fi keyboard, trackpad, multi-monitor live screen viewer, two-way file bridge, app/link launcher, streaming remote, workflow macro pad, clipboard bridge, presentation clicker, audio mixer, and laptop monitor for your Windows PC — no phone app install, no internet needed, and no Node.js or Python needed when running the packaged `.exe`.

## Quick Start (Recommended — Standalone Windows `.exe`)

1. Download **`DigitalKeyboard.exe`** from the [Releases](https://github.com/SAVDEV-TECH/digital-keyboard/releases) page.
2. Double-click **`DigitalKeyboard.exe`** on your Windows laptop.
3. If Windows Defender Firewall prompts you on first run, allow access on **Private networks** only (leave Public networks unchecked).
4. Scan the QR code with your phone camera, enter the 6-digit PIN once (leave **Remember this phone** checked), and control your laptop immediately.

---

## Highlights (Versions 1–6)

- **Pairing, Per-Device Management, HTTPS/WSS & Auto-Update**
  - Random 6-digit PIN with 60-second lockout after 5 wrong attempts; SHA-256 hashed remembered device tokens in `%APPDATA%\DigitalKeyboard\paired_devices.json`.
  - Rename or revoke any individual remembered phone in **More → Prefs**.
  - **Encrypted HTTPS / WSS mode:** Local self-signed ECDSA TLS certificate on port `8766` alongside HTTP (`8765`), toggleable with 1 click in the laptop window.
  - **GitHub Auto-Update Checker (v5):** Check for a newer `DigitalKeyboard.exe` directly from **More → Prefs**.
  - **Privacy Boss Key:** 1-tap `🛡` button in the header releases held keys, mutes audio, and hides all windows (`Win+D`) or locks the laptop.
- **Customizable Quick-Action Bar & Live Latency (v6)**
  - Pin up to 4 favorite actions (`Play/Pause`, `Mute`, `Screenshot`, `Next Slide`, `Copy`, `Paste`, `Ring Laptop`, `Lock`, `Snap Left/Right`) right below the header — always 1 tap away from any tab.
  - Live Wi-Fi round-trip latency (`ms`) shown in the header and **Prefs → Connection Diagnostics**.
- **Type, Keys, Shortcuts & Trackpad Tabs**
  - **Auto-Fullscreen Typing & Full-Screen QWERTY Mode (v6.1):** Automatically expands edge-to-edge when tapping the typing box or rotating to landscape (toggleable in Prefs), plus a dedicated **`⌨ Full`** 5-row tactile laptop QWERTY keyboard with Shift/Caps/modifiers/arrows.
  - Live Unicode-aware typing + Compose mode (with password masking), **🎤 Voice dictation**, 1-tap currency/symbol/emoji strip (`₦`, `$`, `€`, `£`, `¥`, arrows, emoji), holdable modifiers, `F1`–`F12`, 12 one-tap Windows shortcuts, and multi-touch trackpad (speed slider, Drag Lock, natural/classic scroll, tap-to-click).
- **More Tab (11 Built-in Tools)**
  - **🎬 Cast (v6.1 Zero-Disk Movie Cast & Dual Mirror):** Stream movies (`MP4`, `WebM`, `MOV`) directly from your phone to a fullscreen laptop Cinema Player over Wi-Fi using **0 MB of laptop disk space**, with play/pause/seek/volume/fullscreen remote controls, optional synchronized Dual Mirror preview on phone, and 1-tap web/YouTube link casting.
  - **Media (v5 Master Volume Slider + Streaming/Browser Remotes):** Exact **0–100% Windows CoreAudio volume slider** + quick presets (`0/25/50/75/100%`), plus **System**, **YouTube**, **Video/VLC**, and **Browser** remote presets.
  - **Screen (v5 Multi-Monitor + Zoom):** Switch between **Monitor 1**, **Monitor 2**, or **All Displays**, zoom `1× / 1.5× / 2×`, and tap anywhere to **Click**, **2× Click**, **Right Click**, or **Move**.
  - **Files (Two-Way Bridge):** Upload photos/files (`Phone → Laptop` into `Downloads\DigitalKeyboard`) and browse/download from `Received`, `Downloads`, `Desktop`, `Documents`, and `Pictures` (`Laptop → Phone`).
  - **Apps:** Open any `http(s)` URL in the laptop browser or 1-tap launch allowlisted Windows apps (Browser, Explorer, Notepad, Calculator, Terminal, Task Manager, Settings, Paint, VS Code, Snipping Tool).
  - **Num:** Large calculator/spreadsheet numeric keypad.
  - **Clip (v5 Clipboard History):** Two-way clipboard sync + persistent **last 15 items history** with 1-tap **Paste PC** and **Copy**.
  - **Macro (v6 Multi-Step Workflows + JSON Backup):** Build single text snippets, keyboard shortcuts, or **chained multi-step workflows** (Text, Keys, Open URL, Launch App, Wait delay), plus **Export / Import JSON** backup.
  - **Slides:** Oversized Next/Previous presentation remote with Full Screen clicker mode.
  - **System (v6 Power Timer & Find My Laptop):** Live **Battery %, CPU %, RAM %, Active Window**, **🔔 Find My Laptop chime** + custom screen toast popup, **Auto-Sleep / Lock / Shutdown Countdown Timer** (`15m/30m/60m/90m` with live cancel), Privacy Boss Key, Window Snapping, Brightness, and confirmed Power Controls.
  - **Prefs:** **Dark / AMOLED / Light** themes, Quick-Action Bar editor, Auto-Fullscreen Typing & haptics/trackpad toggles, per-device Remembered Phones manager, latency diagnostics, and Update Checker.
