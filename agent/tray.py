from __future__ import annotations

import sys
from typing import Any, Callable

from PIL import Image, ImageDraw


def create_tray_icon_image(*, connected: bool = False, size: int = 64) -> Image.Image:
    """Draw a crisp tray icon representing a mini keyboard with a connection status dot."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Dark rounded tile
    pad = max(2, size // 16)
    radius = max(8, size // 5)
    draw.rounded_rectangle(
        (pad, pad, size - pad, size - pad),
        radius=radius,
        fill=(24, 24, 27, 255),
        outline=(63, 63, 70, 255),
        width=max(2, size // 24),
    )

    # Mini keycaps (2 rows + spacebar)
    key_fill = (228, 228, 231, 255)
    margin_x = int(size * 0.2)
    top_y = int(size * 0.28)
    key_w = int(size * 0.12)
    key_h = int(size * 0.11)
    gap = int(size * 0.05)

    for row in range(2):
        y0 = top_y + row * (key_h + gap)
        for col in range(4):
            x0 = margin_x + col * (key_w + gap)
            draw.rounded_rectangle(
                (x0, y0, x0 + key_w, y0 + key_h),
                radius=2,
                fill=key_fill,
            )

    # Spacebar
    sb_y0 = top_y + 2 * (key_h + gap)
    draw.rounded_rectangle(
        (int(size * 0.26), sb_y0, int(size * 0.74), sb_y0 + key_h),
        radius=2,
        fill=key_fill,
    )

    # Connection status dot in top-right corner
    dot_color = (16, 185, 129, 255) if connected else (245, 158, 11, 255)
    dot_r = max(6, size // 7)
    cx = size - pad - dot_r
    cy = pad + dot_r
    draw.ellipse(
        (cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r),
        fill=dot_color,
        outline=(9, 9, 11, 255),
        width=2,
    )

    return img


class TrayController:
    """Manages the Windows system tray icon and context menu via pystray."""

    def __init__(
        self,
        *,
        on_show: Callable[[], None],
        on_copy_url: Callable[[], None],
        on_copy_pin: Callable[[], None],
        on_disconnect: Callable[[], None],
        on_toggle_autostart: Callable[[], bool],
        is_autostart_enabled: Callable[[], bool],
        is_autostart_supported: Callable[[], bool],
        on_quit: Callable[[], None],
        on_open_downloads: Callable[[], None] | None = None,
    ) -> None:
        self._on_show = on_show
        self._on_copy_url = on_copy_url
        self._on_copy_pin = on_copy_pin
        self._on_disconnect = on_disconnect
        self._on_toggle_autostart = on_toggle_autostart
        self._is_autostart_enabled = is_autostart_enabled
        self._is_autostart_supported = is_autostart_supported
        self._on_quit = on_quit
        self._on_open_downloads = on_open_downloads

        self._connected = False
        self._status_text = "Waiting for phone..."
        self._icon: Any = None
        self._running = False

    @property
    def is_running(self) -> bool:
        return self._running

    def start(self) -> bool:
        """Start the system tray icon in the background. Returns False if unavailable."""
        if sys.platform != "win32":
            return False
        try:
            import pystray  # type: ignore[import-untyped]
        except Exception:
            return False

        def _show(icon: Any, item: Any) -> None:
            self._on_show()

        def _copy_url(icon: Any, item: Any) -> None:
            self._on_copy_url()

        def _copy_pin(icon: Any, item: Any) -> None:
            self._on_copy_pin()

        def _disconnect(icon: Any, item: Any) -> None:
            self._on_disconnect()

        def _open_downloads(icon: Any, item: Any) -> None:
            if self._on_open_downloads is not None:
                self._on_open_downloads()

        def _toggle_autostart(icon: Any, item: Any) -> None:
            self._on_toggle_autostart()
            self._refresh_menu()

        def _quit(icon: Any, item: Any) -> None:
            self._on_quit()

        menu_items: list[Any] = [
            pystray.MenuItem("Show Digital Keyboard", _show, default=True),
            pystray.MenuItem(
                lambda _item: self._status_text,
                None,
                enabled=False,
            ),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Copy URL", _copy_url),
            pystray.MenuItem("Copy PIN", _copy_pin),
            pystray.MenuItem(
                "Disconnect Phone",
                _disconnect,
                enabled=lambda _item: self._connected,
            ),
        ]
        if self._on_open_downloads is not None:
            menu_items.append(pystray.MenuItem("Open Downloads Folder", _open_downloads))
        menu_items.extend(
            [
                pystray.Menu.SEPARATOR,
                pystray.MenuItem(
                    "Start with Windows",
                    _toggle_autostart,
                    checked=lambda _item: self._is_autostart_enabled(),
                    enabled=lambda _item: self._is_autostart_supported(),
                ),
                pystray.Menu.SEPARATOR,
                pystray.MenuItem("Quit", _quit),
            ]
        )
        menu = pystray.Menu(*menu_items)

        self._icon = pystray.Icon(
            "DigitalKeyboard",
            create_tray_icon_image(connected=False),
            "Digital Keyboard — Waiting for phone",
            menu,
        )
        try:
            self._icon.run_detached()
            self._running = True
            return True
        except Exception:
            self._icon = None
            self._running = False
            return False

    def set_status(self, *, connected: bool, label: str = "") -> None:
        self._connected = connected
        if connected:
            self._status_text = f"Connected ({label})" if label else "Connected"
            tooltip = f"Digital Keyboard — {self._status_text}"
        else:
            self._status_text = "Waiting for phone..."
            tooltip = "Digital Keyboard — Waiting for phone"

        if self._icon is not None and self._running:
            try:
                self._icon.icon = create_tray_icon_image(connected=connected)
                self._icon.title = tooltip
                self._icon.update_menu()
            except Exception:
                pass

    def _refresh_menu(self) -> None:
        if self._icon is not None and self._running:
            try:
                self._icon.update_menu()
            except Exception:
                pass

    def notify(self, title: str, message: str) -> bool:
        """Display a native Windows system tray balloon/toast notification."""
        if self._icon is not None and self._running:
            try:
                self._icon.notify(message, title)
                return True
            except Exception:
                return False
        return False

    def stop(self) -> None:
        self._running = False
        if self._icon is not None:
            try:
                self._icon.stop()
            except Exception:
                pass
            self._icon = None
