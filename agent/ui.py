from __future__ import annotations

import queue
import socket
from dataclasses import dataclass
from typing import Callable

import qrcode
from PIL import Image, ImageTk


@dataclass(frozen=True)
class UIEvent:
    kind: str  # "connected" | "disconnected" | "notice" | "pin"
    client_ip: str = ""
    message: str = ""
    pin: str = ""


class AgentWindow:
    """Tkinter desktop window displaying QR code, PIN, status, Disconnect and Stop."""

    def __init__(
        self,
        *,
        url: str,
        initial_pin: str,
        on_disconnect: Callable[[], None],
        on_new_pin: Callable[[], str],
        on_stop: Callable[[], None],
    ) -> None:
        import tkinter as tk

        self._tk = tk
        self._url = url
        self._on_disconnect = on_disconnect
        self._on_new_pin = on_new_pin
        self._on_stop = on_stop
        self._events: queue.Queue[UIEvent] = queue.Queue()
        self._closing = False

        self.root = tk.Tk()
        self.root.title("Digital Keyboard Agent")
        self.root.configure(bg="#09090b")
        self.root.resizable(False, False)
        self.root.protocol("WM_DELETE_WINDOW", self._handle_stop)

        # Build QR code image
        qr = qrcode.QRCode(
            version=None,
            error_correction=qrcode.constants.ERROR_CORRECT_M,
            box_size=7,
            border=2,
        )
        qr.add_data(url)
        qr.make(fit=True)
        pil_img = qr.make_image(fill_color="#09090b", back_color="#ffffff").convert("RGB")
        pil_img = pil_img.resize((220, 220), Image.Resampling.NEAREST)
        self._qr_photo = ImageTk.PhotoImage(pil_img)

        container = tk.Frame(self.root, bg="#09090b", padx=24, pady=20)
        container.pack(fill="both", expand=True)

        # Header
        tk.Label(
            container,
            text="Digital Keyboard",
            font=("Segoe UI", 16, "bold"),
            fg="#f4f4f5",
            bg="#09090b",
        ).pack(anchor="center")

        tk.Label(
            container,
            text=f"Laptop: {socket.gethostname()}",
            font=("Segoe UI", 9),
            fg="#a1a1aa",
            bg="#09090b",
        ).pack(anchor="center", pady=(2, 12))

        # Status badge
        self._status_frame = tk.Frame(
            container,
            bg="#18181b",
            highlightbackground="#27272a",
            highlightthickness=1,
            padx=12,
            pady=8,
        )
        self._status_frame.pack(fill="x", pady=(0, 14))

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
        qr_card.pack(anchor="center", pady=(0, 12))
        tk.Label(qr_card, image=self._qr_photo, bg="#ffffff").pack()

        tk.Label(
            container,
            text="Scan on the same Wi-Fi or open:",
            font=("Segoe UI", 9),
            fg="#a1a1aa",
            bg="#09090b",
        ).pack(anchor="center")

        tk.Label(
            container,
            text=url,
            font=("Consolas", 10, "bold"),
            fg="#38bdf8",
            bg="#09090b",
        ).pack(anchor="center", pady=(2, 14))

        # PIN Card
        pin_card = tk.Frame(
            container,
            bg="#18181b",
            highlightbackground="#27272a",
            highlightthickness=1,
            padx=16,
            pady=10,
        )
        pin_card.pack(fill="x", pady=(0, 10))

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
            font=("Consolas", 24, "bold"),
            fg="#10b981",
            bg="#18181b",
        )
        self._pin_label.pack(anchor="center", pady=(2, 0))

        # Notice area (for takeovers / lockouts / status messages)
        self._notice_label = tk.Label(
            container,
            text="",
            font=("Segoe UI", 9),
            fg="#fbbf24",
            bg="#09090b",
            wraplength=280,
            justify="center",
        )
        self._notice_label.pack(fill="x", pady=(0, 10))

        # Action buttons
        btn_row = tk.Frame(container, bg="#09090b")
        btn_row.pack(fill="x", pady=(4, 0))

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

        tk.Label(
            container,
            text="Local network only · Close or click Stop to release all keys",
            font=("Segoe UI", 8),
            fg="#71717a",
            bg="#09090b",
        ).pack(anchor="center", pady=(12, 0))

        self.root.after(100, self._poll_events)

    @staticmethod
    def _format_pin(pin: str) -> str:
        return f"{pin[:3]} {pin[3:]}" if len(pin) == 6 else pin

    def push_event(self, event: UIEvent) -> None:
        """Thread-safe method for background FastAPI server to update the UI."""
        self._events.put(event)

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
            label = f"Connected ({ev.client_ip})" if ev.client_ip else "Connected"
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

    def _handle_disconnect(self) -> None:
        self._on_disconnect()
        self._notice_label.configure(text="Phone disconnected.", fg="#a1a1aa")

    def _handle_new_pin(self) -> None:
        new_pin = self._on_new_pin()
        self._pin_label.configure(text=self._format_pin(new_pin))
        self._notice_label.configure(
            text="Generated a new PIN and cleared existing sessions.",
            fg="#38bdf8",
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
