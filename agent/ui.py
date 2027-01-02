from __future__ import annotations

import queue
import socket
from dataclasses import dataclass
from typing import Callable

import qrcode
from PIL import Image, ImageTk


@dataclass(frozen=True)
class UIEvent:
    kind: str  # "connected" | "disconnected" | "notice" | "pin" | "devices" | "show" | "quit" | "autostart" | "update_available" | "update_progress"
    client_ip: str = ""
    device_name: str = ""
    message: str = ""
    pin: str = ""
    device_names: tuple[str, ...] = ()
    autostart_enabled: bool | None = None
    update_version: str = ""
    update_url: str = ""
    update_progress: int | None = None


class AgentWindow:
    """Tkinter desktop window displaying top auto-update banner, QR code, HTTPS toggle, PIN, remembered phones, downloads, and controls."""

    def __init__(
        self,
        *,
        url: str,
        initial_pin: str,
        on_disconnect: Callable[[], None],
        on_new_pin: Callable[[], str],
        on_stop: Callable[[], None],
        https_url: str | None = None,
        tls_fingerprint: str = "",
        initial_prefer_https: bool = False,
        on_url_mode_change: Callable[[bool], None] | None = None,
        on_active_url_change: Callable[[str], None] | None = None,
        on_refresh_endpoints: Callable[[], list[dict[str, str]]] | None = None,
        on_open_downloads: Callable[[], None] | None = None,
        on_forget_all: Callable[[], int] | None = None,
        on_toggle_autostart: Callable[[bool], bool] | None = None,
        on_apply_update: Callable[[str], None] | None = None,
        initial_devices: list[str] | None = None,
        initial_endpoints: list[dict[str, str]] | None = None,
        autostart_supported: bool = False,
        initial_autostart: bool = False,
        minimize_to_tray: bool = False,
        start_minimized: bool = False,
    ) -> None:
        import tkinter as tk

        self._tk = tk
        self._endpoints: list[dict[str, str]] = list(initial_endpoints or [])
        if not self._endpoints:
            self._endpoints = [
                {
                    "label": "Local",
                    "interface": "primary",
                    "ip": "",
                    "http_url": url,
                    "https_url": https_url or "",
                }
            ]
        self._selected_endpoint_idx = 0
        self._http_url = self._endpoints[0].get("http_url") or url
        self._https_url = self._endpoints[0].get("https_url") or https_url
        self._tls_fingerprint = tls_fingerprint
        self._on_disconnect = on_disconnect
        self._on_new_pin = on_new_pin
        self._on_stop = on_stop
        self._on_url_mode_change = on_url_mode_change
        self._on_active_url_change = on_active_url_change
        self._on_refresh_endpoints = on_refresh_endpoints
        self._on_open_downloads = on_open_downloads
        self._on_forget_all = on_forget_all
        self._on_toggle_autostart = on_toggle_autostart
        self._on_apply_update = on_apply_update
        self._minimize_to_tray = minimize_to_tray
        self._events: queue.Queue[UIEvent] = queue.Queue()
        self._closing = False
        self._pending_update_url: str = ""
        self._updating_now: bool = False

        use_https_now = bool(initial_prefer_https and self._https_url)
        initial_url = self._https_url if (use_https_now and self._https_url) else self._http_url

        self.root = tk.Tk()
        self.root.title("Digital Keyboard Agent v6.6")
        self.root.configure(bg="#09090b")
        self.root.resizable(False, False)
        self.root.protocol(
            "WM_DELETE_WINDOW",
            self._handle_hide_to_tray if minimize_to_tray else self._handle_stop,
        )

        self._qr_photo = self._build_qr_photo(initial_url)

        container = tk.Frame(self.root, bg="#09090b", padx=22, pady=16)
        container.pack(fill="both", expand=True)
        self._container = container

        # Top Auto-Update Banner (hidden until a newer GitHub Release is detected)
        self._update_banner = tk.Frame(
            container,
            bg="#064e3b",
            highlightbackground="#10b981",
            highlightthickness=1,
            padx=10,
            pady=8,
        )
        self._update_label = tk.Label(
            self._update_banner,
            text="",
            font=("Segoe UI", 9, "bold"),
            fg="#ecfdf5",
            bg="#064e3b",
            anchor="w",
        )
        self._update_label.pack(side="left", fill="x", expand=True, padx=(0, 8))

        self._update_btn = tk.Button(
            self._update_banner,
            text="Update Now",
            command=self._handle_apply_update,
            font=("Segoe UI", 9, "bold"),
            fg="#ffffff",
            bg="#10b981",
            activebackground="#059669",
            activeforeground="#ffffff",
            relief="flat",
            padx=10,
            pady=3,
            cursor="hand2",
        )
        self._update_btn.pack(side="right")

        # Header
        self._header_label = tk.Label(
            container,
            text="Digital Keyboard v6.6",
            font=("Segoe UI", 15, "bold"),
            fg="#f4f4f5",
            bg="#09090b",
        )
        self._header_label.pack(anchor="center")

        tk.Label(
            container,
            text=f"Laptop: {socket.gethostname()}",
            font=("Segoe UI", 9),
            fg="#a1a1aa",
            bg="#09090b",
        ).pack(anchor="center", pady=(2, 8))

        # Status badge
        self._status_frame = tk.Frame(
            container,
            bg="#18181b",
            highlightbackground="#27272a",
            highlightthickness=1,
            padx=12,
            pady=7,
        )
        self._status_frame.pack(fill="x", pady=(0, 10))

        self._status_dot = tk.Label(
            self._status_frame,
            text="●",
            font=("Segoe UI", 11),
            fg="#f59e0b",
            bg="#18181b",
        )
        self._status_dot.pack(side="left", padx=(0, 8))

        self._status_label = tk.Label(
            self._status_frame,
            text="Waiting for phone...",
            font=("Segoe UI", 10, "bold"),
            fg="#e4e4e7",
            bg="#18181b",
        )
        self._status_label.pack(side="left")

        # QR Card
        qr_card = tk.Frame(container, bg="#ffffff", padx=8, pady=8)
        qr_card.pack(anchor="center", pady=(0, 8))
        self._qr_label = tk.Label(qr_card, image=self._qr_photo, bg="#ffffff")
        self._qr_label.pack()

        tk.Label(
            container,
            text="Works 100% offline · Wi-Fi, Hotspot, or USB Cable:",
            font=("Segoe UI", 9),
            fg="#a1a1aa",
            bg="#09090b",
        ).pack(anchor="center")

        self._url_label = tk.Label(
            container,
            text=initial_url,
            font=("Consolas", 10, "bold"),
            fg="#10b981" if use_https_now else "#38bdf8",
            bg="#09090b",
        )
        self._url_label.pack(anchor="center", pady=(2, 4))

        # Multi-adapter switcher row (Wi-Fi / Hotspot / USB Cable + Refresh)
        self._adapter_row = tk.Frame(container, bg="#09090b")
        self._adapter_row.pack(anchor="center", pady=(0, 4))
        self._render_adapter_buttons()

        self._tls_hint_label = tk.Label(
            container,
            text="",
            font=("Segoe UI", 8),
            fg="#a1a1aa",
            bg="#09090b",
            wraplength=280,
            justify="center",
        )
        self._tls_hint_label.pack(anchor="center", pady=(0, 6))

        # HTTPS toggle
        self._https_var = tk.BooleanVar(value=use_https_now)
        self._https_chk = tk.Checkbutton(
            container,
            text="Encrypted HTTPS / WSS QR (shared Wi-Fi)",
            variable=self._https_var,
            command=self._handle_toggle_https,
            state="normal" if https_url else "disabled",
            font=("Segoe UI", 9),
            fg="#d4d4d8",
            bg="#09090b",
            activebackground="#09090b",
            activeforeground="#ffffff",
            selectcolor="#18181b",
            disabledforeground="#52525b",
            cursor="hand2" if https_url else "arrow",
        )
        self._https_chk.pack(anchor="w", pady=(0, 8))

        # PIN Card
        pin_card = tk.Frame(
            container,
            bg="#18181b",
            highlightbackground="#27272a",
            highlightthickness=1,
            padx=16,
            pady=7,
        )
        pin_card.pack(fill="x", pady=(0, 8))

        tk.Label(
            pin_card,
            text="PAIRING PIN",
            font=("Segoe UI", 8, "bold"),
            fg="#a1a1aa",
            bg="#18181b",
        ).pack(anchor="center")

        self._pin_label = tk.Label(
            pin_card,
            text=self._format_pin(initial_pin),
            font=("Consolas", 22, "bold"),
            fg="#10b981",
            bg="#18181b",
        )
        self._pin_label.pack(anchor="center", pady=(2, 0))

        # Remembered phones card
        devices_card = tk.Frame(
            container,
            bg="#18181b",
            highlightbackground="#27272a",
            highlightthickness=1,
            padx=12,
            pady=7,
        )
        devices_card.pack(fill="x", pady=(0, 8))

        devices_top = tk.Frame(devices_card, bg="#18181b")
        devices_top.pack(fill="x")

        self._devices_title = tk.Label(
            devices_top,
            text="Remembered phones: 0",
            font=("Segoe UI", 9, "bold"),
            fg="#e4e4e7",
            bg="#18181b",
        )
        self._devices_title.pack(side="left")

        self._forget_btn = tk.Button(
            devices_top,
            text="Forget all",
            command=self._handle_forget_all,
            state="disabled",
            font=("Segoe UI", 8, "bold"),
            fg="#fca5a5",
            bg="#27272a",
            activebackground="#3f3f46",
            activeforeground="#fecaca",
            disabledforeground="#52525b",
            relief="flat",
            padx=8,
            pady=2,
            cursor="hand2",
        )
        self._forget_btn.pack(side="right")

        self._devices_list_label = tk.Label(
            devices_card,
            text="No remembered phones yet",
            font=("Segoe UI", 8),
            fg="#a1a1aa",
            bg="#18181b",
            wraplength=260,
            justify="left",
            anchor="w",
        )
        self._devices_list_label.pack(fill="x", pady=(3, 0))

        # Start with Windows + Open Downloads row
        opts_row = tk.Frame(container, bg="#09090b")
        opts_row.pack(fill="x", pady=(0, 6))

        self._autostart_var = tk.BooleanVar(value=initial_autostart)
        self._autostart_chk = tk.Checkbutton(
            opts_row,
            text="Start with Windows",
            variable=self._autostart_var,
            command=self._handle_toggle_autostart,
            state="normal" if autostart_supported else "disabled",
            font=("Segoe UI", 9),
            fg="#d4d4d8",
            bg="#09090b",
            activebackground="#09090b",
            activeforeground="#ffffff",
            selectcolor="#18181b",
            disabledforeground="#52525b",
            cursor="hand2" if autostart_supported else "arrow",
        )
        self._autostart_chk.pack(side="left")

        if on_open_downloads is not None:
            tk.Button(
                opts_row,
                text="Downloads",
                command=on_open_downloads,
                font=("Segoe UI", 8, "bold"),
                fg="#38bdf8",
                bg="#18181b",
                activebackground="#27272a",
                activeforeground="#7dd3fc",
                relief="flat",
                padx=8,
                pady=3,
                cursor="hand2",
            ).pack(side="right")

        # Notice area
        self._notice_label = tk.Label(
            container,
            text="",
            font=("Segoe UI", 9),
            fg="#fbbf24",
            bg="#09090b",
            wraplength=280,
            justify="center",
        )
        self._notice_label.pack(fill="x", pady=(0, 6))

        # Action buttons
        btn_row = tk.Frame(container, bg="#09090b")
        btn_row.pack(fill="x", pady=(2, 0))

        self._disconnect_btn = tk.Button(
            btn_row,
            text="Disconnect",
            command=self._handle_disconnect,
            state="disabled",
            font=("Segoe UI", 10, "bold"),
            fg="#f4f4f5",
            bg="#27272a",
            activebackground="#3f3f46",
            activeforeground="#ffffff",
            disabledforeground="#52525b",
            relief="flat",
            padx=12,
            pady=8,
            cursor="hand2",
        )
        self._disconnect_btn.pack(side="left", expand=True, fill="x", padx=(0, 6))

        self._new_pin_btn = tk.Button(
            btn_row,
            text="New PIN",
            command=self._handle_new_pin,
            font=("Segoe UI", 10),
            fg="#e4e4e7",
            bg="#27272a",
            activebackground="#3f3f46",
            activeforeground="#ffffff",
            relief="flat",
            padx=10,
            pady=8,
            cursor="hand2",
        )
        self._new_pin_btn.pack(side="left", padx=(0, 6))

        self._stop_btn = tk.Button(
            btn_row,
            text="Stop",
            command=self._handle_stop,
            font=("Segoe UI", 10, "bold"),
            fg="#ffffff",
            bg="#dc2626",
            activebackground="#b91c1c",
            activeforeground="#ffffff",
            relief="flat",
            padx=14,
            pady=8,
            cursor="hand2",
        )
        self._stop_btn.pack(side="left", expand=True, fill="x")

        footer_text = (
            "Close hides to system tray · Click Stop or tray → Quit to exit"
            if minimize_to_tray
            else "Local network only · Close or click Stop to release all keys"
        )
        tk.Label(
            container,
            text=footer_text,
            font=("Segoe UI", 8),
            fg="#71717a",
            bg="#09090b",
        ).pack(anchor="center", pady=(8, 0))

        self._update_devices_display(tuple(initial_devices or ()))
        self._refresh_tls_hint(use_https_now)

        if start_minimized and minimize_to_tray:
            self.root.withdraw()

        self.root.after(100, self._poll_events)

    @staticmethod
    def _build_qr_photo(url: str) -> ImageTk.PhotoImage:
        qr = qrcode.QRCode(
            version=None,
            error_correction=qrcode.constants.ERROR_CORRECT_M,
            box_size=7,
            border=2,
        )
        qr.add_data(url)
        qr.make(fit=True)
        pil_img = qr.make_image(fill_color="#09090b", back_color="#ffffff").convert("RGB")
        pil_img = pil_img.resize((190, 190), Image.Resampling.NEAREST)
        return ImageTk.PhotoImage(pil_img)

    @staticmethod
    def _format_pin(pin: str) -> str:
        return f"{pin[:3]} {pin[3:]}" if len(pin) == 6 else pin

    def _refresh_tls_hint(self, use_https: bool) -> None:
        if use_https and self._https_url:
            fp_text = f" · Cert {self._tls_fingerprint}" if self._tls_fingerprint else ""
            self._tls_hint_label.configure(
                text=f"Encrypted TLS · Tap Advanced → Proceed once on phone{fp_text}",
                fg="#34d399",
            )
        else:
            self._tls_hint_label.configure(text="")

    def _render_adapter_buttons(self) -> None:
        tk = self._tk
        for child in self._adapter_row.winfo_children():
            child.destroy()

        for idx, ep in enumerate(self._endpoints[:3]):
            is_selected = idx == self._selected_endpoint_idx
            label = ep.get("label") or "Local"
            tk.Button(
                self._adapter_row,
                text=label,
                command=lambda i=idx: self._select_endpoint(i),
                font=("Segoe UI", 8, "bold" if is_selected else "normal"),
                fg="#ecfdf5" if is_selected else "#a1a1aa",
                bg="#065f46" if is_selected else "#18181b",
                activebackground="#047857",
                activeforeground="#ffffff",
                relief="flat",
                padx=8,
                pady=2,
                cursor="hand2",
            ).pack(side="left", padx=(0, 4))

        if self._on_refresh_endpoints is not None:
            tk.Button(
                self._adapter_row,
                text="↻ Refresh IPs",
                command=self._handle_refresh_endpoints,
                font=("Segoe UI", 8),
                fg="#38bdf8",
                bg="#18181b",
                activebackground="#27272a",
                activeforeground="#7dd3fc",
                relief="flat",
                padx=7,
                pady=2,
                cursor="hand2",
            ).pack(side="left")

    def _apply_current_url(self) -> None:
        use_https = bool(self._https_var.get() and self._https_url)
        target_url = self._https_url if (use_https and self._https_url) else self._http_url
        self._qr_photo = self._build_qr_photo(target_url)
        self._qr_label.configure(image=self._qr_photo)
        self._url_label.configure(
            text=target_url,
            fg="#10b981" if use_https else "#38bdf8",
        )
        self._refresh_tls_hint(use_https)
        if self._on_active_url_change is not None:
            self._on_active_url_change(target_url)

    def _select_endpoint(self, idx: int) -> None:
        if idx < 0 or idx >= len(self._endpoints):
            return
        self._selected_endpoint_idx = idx
        ep = self._endpoints[idx]
        self._http_url = ep.get("http_url") or self._http_url
        self._https_url = ep.get("https_url") or None
        self._render_adapter_buttons()
        self._apply_current_url()
        self._notice_label.configure(
            text=f"Switched QR to {ep.get('label', 'Local')} ({ep.get('ip', '')}).",
            fg="#38bdf8",
        )

    def _handle_refresh_endpoints(self) -> None:
        if self._on_refresh_endpoints is None:
            return
        try:
            fresh = self._on_refresh_endpoints()
        except Exception:
            fresh = []
        if not fresh:
            return
        current_ip = (
            self._endpoints[self._selected_endpoint_idx].get("ip")
            if 0 <= self._selected_endpoint_idx < len(self._endpoints)
            else ""
        )
        self._endpoints = fresh
        new_idx = 0
        for i, ep in enumerate(fresh):
            if ep.get("label") == "USB Cable" and current_ip != ep.get("ip"):
                # Prioritize newly plugged-in USB cable if user clicked Refresh after plugging in
                new_idx = i
                break
            if ep.get("ip") == current_ip:
                new_idx = i
        self._selected_endpoint_idx = new_idx
        ep = self._endpoints[new_idx]
        self._http_url = ep.get("http_url") or self._http_url
        self._https_url = ep.get("https_url") or None
        self._render_adapter_buttons()
        self._apply_current_url()
        self._notice_label.configure(
            text=f"Refreshed {len(fresh)} network {'adapter' if len(fresh) == 1 else 'adapters'} ({ep.get('label', 'Local')}).",
            fg="#38bdf8",
        )

    def _handle_toggle_https(self) -> None:
        use_https = bool(self._https_var.get() and self._https_url)
        self._apply_current_url()
        if self._on_url_mode_change is not None:
            self._on_url_mode_change(use_https)

    def push_event(self, event: UIEvent) -> None:
        """Thread-safe method for background server or tray to update the UI."""
        self._events.put(event)

    def show_window(self) -> None:
        """Thread-safe request to restore and focus the desktop window."""
        self.push_event(UIEvent(kind="show"))

    def request_quit(self) -> None:
        """Thread-safe request to stop the agent and close the window."""
        self.push_event(UIEvent(kind="quit"))

    def _update_devices_display(self, device_names: tuple[str, ...]) -> None:
        count = len(device_names)
        self._devices_title.configure(text=f"Remembered phones: {count}")
        if count == 0:
            self._devices_list_label.configure(text="No remembered phones yet")
            self._forget_btn.configure(state="disabled")
        else:
            shown = ", ".join(device_names[:4])
            if count > 4:
                shown += f" +{count - 4} more"
            self._devices_list_label.configure(text=shown)
            self._forget_btn.configure(state="normal")

    def _poll_events(self) -> None:
        if self._closing:
            return
        try:
            while True:
                ev = self._events.get_nowait()
                self._apply_event(ev)
        except queue.Empty:
            pass
        if not self._closing:
            self.root.after(100, self._poll_events)

    def _apply_event(self, ev: UIEvent) -> None:
        if ev.kind == "connected":
            self._status_dot.configure(fg="#10b981")
            who = ev.device_name or ev.client_ip
            if ev.device_name and ev.client_ip:
                label = f"Connected: {ev.device_name} ({ev.client_ip})"
            elif who:
                label = f"Connected ({who})"
            else:
                label = "Connected"
            self._status_label.configure(text=label, fg="#10b981")
            self._disconnect_btn.configure(state="normal", bg="#d97706")
            if ev.message:
                self._notice_label.configure(text=ev.message, fg="#fbbf24")
            else:
                self._notice_label.configure(text="")
        elif ev.kind == "disconnected":
            self._status_dot.configure(fg="#f59e0b")
            self._status_label.configure(text="Waiting for phone...", fg="#e4e4e7")
            self._disconnect_btn.configure(state="disabled", bg="#27272a")
            if ev.message:
                self._notice_label.configure(text=ev.message, fg="#a1a1aa")
        elif ev.kind == "notice":
            self._notice_label.configure(text=ev.message, fg="#fbbf24")
        elif ev.kind == "pin":
            self._pin_label.configure(text=self._format_pin(ev.pin))
        elif ev.kind == "devices":
            self._update_devices_display(ev.device_names)
        elif ev.kind == "autostart" and ev.autostart_enabled is not None:
            self._autostart_var.set(ev.autostart_enabled)
        elif ev.kind == "update_available":
            self._pending_update_url = ev.update_url
            self._updating_now = False
            self._update_label.configure(text=f"Update v{ev.update_version} is ready!")
            self._update_btn.configure(text="Update Now", state="normal", bg="#10b981")
            if not self._update_banner.winfo_ismapped():
                self._update_banner.pack(
                    before=self._header_label,
                    fill="x",
                    pady=(0, 10),
                )
        elif ev.kind == "update_progress":
            if ev.update_progress is not None:
                self._update_label.configure(
                    text=ev.message or f"Downloading update… {ev.update_progress}%"
                )
                self._update_btn.configure(
                    text=f"{ev.update_progress}%",
                    state="disabled",
                    bg="#047857",
                )
            else:
                self._updating_now = False
                self._update_label.configure(text=ev.message or "Update failed. Try again.")
                self._update_btn.configure(text="Retry", state="normal", bg="#10b981")
        elif ev.kind == "show":
            self.root.deiconify()
            self.root.lift()
            try:
                self.root.focus_force()
            except Exception:
                pass
        elif ev.kind == "quit":
            self._handle_stop()

    def _handle_apply_update(self) -> None:
        if self._updating_now or not self._pending_update_url or self._on_apply_update is None:
            return
        self._updating_now = True
        self._update_label.configure(text="Starting automatic update…")
        self._update_btn.configure(text="0%", state="disabled", bg="#047857")
        self._on_apply_update(self._pending_update_url)

    def _handle_hide_to_tray(self) -> None:
        self.root.withdraw()

    def _handle_disconnect(self) -> None:
        self._on_disconnect()
        self._notice_label.configure(text="Phone disconnected.", fg="#a1a1aa")

    def _handle_new_pin(self) -> None:
        new_pin = self._on_new_pin()
        self._pin_label.configure(text=self._format_pin(new_pin))
        self._notice_label.configure(
            text="Generated a new PIN and disconnected active session.",
            fg="#38bdf8",
        )

    def _handle_forget_all(self) -> None:
        if self._on_forget_all is None:
            return
        removed = self._on_forget_all()
        self._update_devices_display(())
        self._notice_label.configure(
            text=f"Forgot {removed} remembered {'phone' if removed == 1 else 'phones'}.",
            fg="#fca5a5",
        )

    def _handle_toggle_autostart(self) -> None:
        if self._on_toggle_autostart is None:
            return
        desired = bool(self._autostart_var.get())
        actual = self._on_toggle_autostart(desired)
        self._autostart_var.set(actual)
        self._notice_label.configure(
            text=(
                "Enabled Start with Windows."
                if actual
                else "Disabled Start with Windows."
            ),
            fg="#a1a1aa",
        )

    def _handle_stop(self) -> None:
        if self._closing:
            return
        self._closing = True
        try:
            self._on_stop()
        finally:
            self.root.destroy()

    def run(self) -> None:
        self.root.mainloop()
