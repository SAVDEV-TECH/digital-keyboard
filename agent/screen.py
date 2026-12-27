from __future__ import annotations

import ctypes
import io
import sys
from dataclasses import dataclass
from typing import Callable

from PIL import Image


DEFAULT_MAX_WIDTH = 960
DEFAULT_JPEG_QUALITY = 65


@dataclass(frozen=True)
class ScreenFrame:
    jpeg_bytes: bytes
    screen_width: int
    screen_height: int
    image_width: int
    image_height: int


def _get_windows_screen_size() -> tuple[int, int] | None:
    if sys.platform != "win32":
        return None
    try:
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        w = int(user32.GetSystemMetrics(0))
        h = int(user32.GetSystemMetrics(1))
        if w > 0 and h > 0:
            return w, h
    except Exception:
        pass
    return None


def _grab_screen_default() -> Image.Image:
    from PIL import ImageGrab

    return ImageGrab.grab()


class ScreenCapturer:
    """Captures scaled JPEG screenshots of the laptop screen and maps normalized taps to pixels."""

    def __init__(
        self,
        *,
        grabber: Callable[[], Image.Image] | None = None,
        size_getter: Callable[[], tuple[int, int] | None] | None = None,
    ) -> None:
        self._grabber = grabber or _grab_screen_default
        self._size_getter = size_getter or _get_windows_screen_size
        self._last_screen_size: tuple[int, int] | None = None

    def capture_jpeg(
        self,
        *,
        max_width: int = DEFAULT_MAX_WIDTH,
        quality: int = DEFAULT_JPEG_QUALITY,
    ) -> ScreenFrame:
        clamped_w = max(320, min(1600, int(max_width)))
        clamped_q = max(30, min(90, int(quality)))

        img = self._grabber()
        screen_w, screen_h = img.size
        self._last_screen_size = (screen_w, screen_h)

        if img.mode != "RGB":
            img = img.convert("RGB")

        out_w, out_h = screen_w, screen_h
        if screen_w > clamped_w:
            scale = clamped_w / float(screen_w)
            out_w = clamped_w
            out_h = max(1, int(round(screen_h * scale)))
            img = img.resize((out_w, out_h), Image.Resampling.BILINEAR)

        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=clamped_q, optimize=True)
        return ScreenFrame(
            jpeg_bytes=buf.getvalue(),
            screen_width=screen_w,
            screen_height=screen_h,
            image_width=out_w,
            image_height=out_h,
        )

    def get_screen_size(self) -> tuple[int, int]:
        if self._last_screen_size is not None:
            return self._last_screen_size
        detected = self._size_getter()
        if detected is not None:
            self._last_screen_size = detected
            return detected
        return (1920, 1080)

    def norm_to_pixels(self, x_norm: float, y_norm: float) -> tuple[int, int]:
        x = max(0.0, min(1.0, float(x_norm)))
        y = max(0.0, min(1.0, float(y_norm)))
        w, h = self.get_screen_size()
        px = min(max(0, int(round(x * (w - 1)))), max(0, w - 1))
        py = min(max(0, int(round(y * (h - 1)))), max(0, h - 1))
        return px, py
