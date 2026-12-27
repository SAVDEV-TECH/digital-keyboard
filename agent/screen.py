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
class MonitorInfo:
    id: str
    label: str
    left: int
    top: int
    width: int
    height: int
    is_primary: bool = False

    def to_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "label": self.label,
            "width": self.width,
            "height": self.height,
            "is_primary": self.is_primary,
        }


@dataclass(frozen=True)
class ScreenFrame:
    jpeg_bytes: bytes
    screen_width: int
    screen_height: int
    image_width: int
    image_height: int
    monitor_id: str


class _Rect(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class _MonitorInfoStruct(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_ulong),
        ("rcMonitor", _Rect),
        ("rcWork", _Rect),
        ("dwFlags", ctypes.c_ulong),
    ]


def _enumerate_windows_monitors() -> list[MonitorInfo]:
    if sys.platform != "win32":
        return []
    try:
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]
        monitors: list[MonitorInfo] = []
        MONITORINFOF_PRIMARY = 1

        MonitorEnumProc = ctypes.WINFUNCTYPE(
            ctypes.c_int,
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.POINTER(_Rect),
            ctypes.c_long,
        )

        def _callback(hmonitor: int, hdc: int, lprect: object, lparam: int) -> int:
            info = _MonitorInfoStruct()
            info.cbSize = ctypes.sizeof(_MonitorInfoStruct)
            if user32.GetMonitorInfoW(hmonitor, ctypes.byref(info)):
                r = info.rcMonitor
                idx = len(monitors)
                is_primary = bool(info.dwFlags & MONITORINFOF_PRIMARY)
                w = max(1, int(r.right - r.left))
                h = max(1, int(r.bottom - r.top))
                label = f"Monitor {idx + 1} (Primary)" if is_primary else f"Monitor {idx + 1}"
                monitors.append(
                    MonitorInfo(
                        id=str(idx),
                        label=label,
                        left=int(r.left),
                        top=int(r.top),
                        width=w,
                        height=h,
                        is_primary=is_primary,
                    )
                )
            return 1

        user32.EnumDisplayMonitors(None, None, MonitorEnumProc(_callback), 0)
        return monitors
    except Exception:
        return []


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


def _grab_screen_default(bbox: tuple[int, int, int, int] | None = None, all_screens: bool = False) -> Image.Image:
    from PIL import ImageGrab

    if bbox is not None:
        return ImageGrab.grab(bbox=bbox, all_screens=True)
    return ImageGrab.grab(all_screens=all_screens)


class ScreenCapturer:
    """Captures scaled JPEG screenshots across one or multiple displays and maps taps to pixels."""

    def __init__(
        self,
        *,
        grabber: Callable[..., Image.Image] | None = None,
        size_getter: Callable[[], tuple[int, int] | None] | None = None,
        monitor_lister: Callable[[], list[MonitorInfo]] | None = None,
    ) -> None:
        self._grabber = grabber
        self._size_getter = size_getter or _get_windows_screen_size
        self._monitor_lister = monitor_lister or _enumerate_windows_monitors
        self._last_bounds: dict[str, tuple[int, int, int, int]] = {}
        self._last_monitor_id: str = "0"

    def list_monitors(self) -> list[MonitorInfo]:
        physical = list(self._monitor_lister())
        if not physical:
            w, h = self._size_getter() or (1920, 1080)
            return [
                MonitorInfo(
                    id="0",
                    label="Primary Display",
                    left=0,
                    top=0,
                    width=w,
                    height=h,
                    is_primary=True,
                )
            ]

        if len(physical) == 1:
            return physical

        min_l = min(m.left for m in physical)
        min_t = min(m.top for m in physical)
        max_r = max(m.left + m.width for m in physical)
        max_b = max(m.top + m.height for m in physical)
        all_entry = MonitorInfo(
            id="all",
            label="All Displays",
            left=min_l,
            top=min_t,
            width=max(1, max_r - min_l),
            height=max(1, max_b - min_t),
            is_primary=False,
        )
        return [*physical, all_entry]

    def _find_monitor(self, monitor_id: str | None) -> MonitorInfo:
        monitors = self.list_monitors()
        if monitor_id:
            for mon in monitors:
                if mon.id == monitor_id:
                    return mon
        for mon in monitors:
            if mon.is_primary:
                return mon
        return monitors[0]

    def _invoke_grabber(self, monitor: MonitorInfo, is_multi: bool) -> Image.Image:
        if self._grabber is not None:
            try:
                return self._grabber(monitor)
            except TypeError:
                return self._grabber()
        if monitor.id == "all":
            return _grab_screen_default(all_screens=True)
        if is_multi:
            bbox = (
                monitor.left,
                monitor.top,
                monitor.left + monitor.width,
                monitor.top + monitor.height,
            )
            return _grab_screen_default(bbox=bbox, all_screens=True)
        return _grab_screen_default(all_screens=False)

    def capture_jpeg(
        self,
        *,
        max_width: int = DEFAULT_MAX_WIDTH,
        quality: int = DEFAULT_JPEG_QUALITY,
        monitor: str | None = None,
    ) -> ScreenFrame:
        clamped_w = max(320, min(1600, int(max_width)))
        clamped_q = max(30, min(90, int(quality)))

        monitors = self.list_monitors()
        selected = self._find_monitor(monitor)
        img = self._invoke_grabber(selected, is_multi=len(monitors) > 1)
        screen_w, screen_h = img.size

        self._last_bounds[selected.id] = (selected.left, selected.top, screen_w, screen_h)
        self._last_monitor_id = selected.id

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
            monitor_id=selected.id,
        )

    def norm_to_pixels(
        self,
        x_norm: float,
        y_norm: float,
        *,
        monitor: str | None = None,
    ) -> tuple[int, int]:
        x = max(0.0, min(1.0, float(x_norm)))
        y = max(0.0, min(1.0, float(y_norm)))
        target_id = monitor or self._last_monitor_id
        bounds = self._last_bounds.get(target_id)
        if bounds is None:
            mon = self._find_monitor(target_id)
            bounds = (mon.left, mon.top, mon.width, mon.height)
        left, top, w, h = bounds
        px = left + min(max(0, int(round(x * (w - 1)))), max(0, w - 1))
        py = top + min(max(0, int(round(y * (h - 1)))), max(0, h - 1))
        return px, py
