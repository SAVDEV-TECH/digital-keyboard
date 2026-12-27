from __future__ import annotations

import ctypes
import os
import sys
from pathlib import Path
from typing import Any, Callable


class _SystemPowerStatus(ctypes.Structure):
    _fields_ = [
        ("ACLineStatus", ctypes.c_ubyte),
        ("BatteryFlag", ctypes.c_ubyte),
        ("BatteryLifePercent", ctypes.c_ubyte),
        ("SystemStatusFlag", ctypes.c_ubyte),
        ("BatteryLifeTime", ctypes.c_ulong),
        ("BatteryFullLifeTime", ctypes.c_ulong),
    ]


class _MemoryStatusEx(ctypes.Structure):
    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        ("ullTotalPhys", ctypes.c_ulonglong),
        ("ullAvailPhys", ctypes.c_ulonglong),
        ("ullTotalPageFile", ctypes.c_ulonglong),
        ("ullAvailPageFile", ctypes.c_ulonglong),
        ("ullTotalVirtual", ctypes.c_ulonglong),
        ("ullAvailVirtual", ctypes.c_ulonglong),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


class _FileTime(ctypes.Structure):
    _fields_ = [
        ("dwLowDateTime", ctypes.c_ulong),
        ("dwHighDateTime", ctypes.c_ulong),
    ]


def _filetime_to_int(ft: _FileTime) -> int:
    return (ft.dwHighDateTime << 32) | ft.dwLowDateTime


def _read_linux_memory() -> tuple[int | None, float | None, float | None]:
    meminfo = Path("/proc/meminfo")
    if not meminfo.is_file():
        return None, None, None
    try:
        vals: dict[str, int] = {}
        for line in meminfo.read_text(encoding="utf-8").splitlines():
            parts = line.split(":")
            if len(parts) == 2:
                key = parts[0].strip()
                num = parts[1].strip().split()[0]
                if num.isdigit():
                    vals[key] = int(num)
        total_kb = vals.get("MemTotal", 0)
        avail_kb = vals.get("MemAvailable", vals.get("MemFree", 0))
        if total_kb <= 0:
            return None, None, None
        used_kb = max(0, total_kb - avail_kb)
        pct = int(round((used_kb / total_kb) * 100))
        return pct, round(used_kb / (1024 * 1024), 1), round(total_kb / (1024 * 1024), 1)
    except Exception:
        return None, None, None


class SystemMonitor:
    """Reads live laptop battery, CPU, RAM, and active window title with zero extra dependencies."""

    def __init__(
        self,
        *,
        provider: Callable[[], dict[str, Any]] | None = None,
    ) -> None:
        self._provider = provider
        self._prev_cpu_times: tuple[int, int, int] | None = None

    def _read_windows_status(self) -> dict[str, Any]:
        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
        user32 = ctypes.windll.user32  # type: ignore[attr-defined]

        # Battery
        battery_percent: int | None = None
        charging: bool | None = None
        try:
            ps = _SystemPowerStatus()
            if kernel32.GetSystemPowerStatus(ctypes.byref(ps)):
                if ps.BatteryLifePercent <= 100:
                    battery_percent = int(ps.BatteryLifePercent)
                if ps.ACLineStatus in (0, 1):
                    charging = ps.ACLineStatus == 1
        except Exception:
            pass

        # RAM
        ram_percent: int | None = None
        ram_used_gb: float | None = None
        ram_total_gb: float | None = None
        try:
            mem = _MemoryStatusEx()
            mem.dwLength = ctypes.sizeof(_MemoryStatusEx)
            if kernel32.GlobalMemoryStatusEx(ctypes.byref(mem)):
                ram_percent = int(mem.dwMemoryLoad)
                total = mem.ullTotalPhys / (1024**3)
                used = max(0, mem.ullTotalPhys - mem.ullAvailPhys) / (1024**3)
                ram_total_gb = round(total, 1)
                ram_used_gb = round(used, 1)
        except Exception:
            pass

        # CPU %
        cpu_percent: int | None = None
        try:
            idle_ft, kernel_ft, user_ft = _FileTime(), _FileTime(), _FileTime()
            if kernel32.GetSystemTimes(
                ctypes.byref(idle_ft),
                ctypes.byref(kernel_ft),
                ctypes.byref(user_ft),
            ):
                cur = (
                    _filetime_to_int(idle_ft),
                    _filetime_to_int(kernel_ft),
                    _filetime_to_int(user_ft),
                )
                if self._prev_cpu_times is not None:
                    d_idle = cur[0] - self._prev_cpu_times[0]
                    d_kernel = cur[1] - self._prev_cpu_times[1]
                    d_user = cur[2] - self._prev_cpu_times[2]
                    d_total = d_kernel + d_user
                    if d_total > 0:
                        busy = max(0, d_total - d_idle)
                        cpu_percent = max(0, min(100, int(round((busy / d_total) * 100))))
                self._prev_cpu_times = cur
        except Exception:
            pass

        # Active window title
        active_window = ""
        try:
            hwnd = user32.GetForegroundWindow()
            if hwnd:
                length = int(user32.GetWindowTextLengthW(hwnd))
                if length > 0:
                    buf = ctypes.create_unicode_buffer(min(length + 1, 256))
                    user32.GetWindowTextW(hwnd, buf, len(buf))
                    active_window = buf.value.strip()
        except Exception:
            pass

        return {
            "battery_percent": battery_percent,
            "charging": charging,
            "ram_percent": ram_percent,
            "ram_used_gb": ram_used_gb,
            "ram_total_gb": ram_total_gb,
            "cpu_percent": cpu_percent,
            "active_window": active_window,
        }

    def _read_posix_status(self) -> dict[str, Any]:
        ram_pct, ram_used, ram_total = _read_linux_memory()
        cpu_pct: int | None = None
        try:
            load1, _, _ = os.getloadavg()
            cores = os.cpu_count() or 1
            cpu_pct = max(0, min(100, int(round((load1 / cores) * 100))))
        except Exception:
            pass

        return {
            "battery_percent": None,
            "charging": None,
            "ram_percent": ram_pct,
            "ram_used_gb": ram_used,
            "ram_total_gb": ram_total,
            "cpu_percent": cpu_pct,
            "active_window": "",
        }

    def snapshot(self) -> dict[str, Any]:
        if self._provider is not None:
            return dict(self._provider())
        if sys.platform == "win32":
            return self._read_windows_status()
        return self._read_posix_status()
