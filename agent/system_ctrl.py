from __future__ import annotations

import ctypes
import subprocess
import sys
from typing import Any, Callable


CREATE_NO_WINDOW = 0x08000000


def _run_hidden_powershell(script: str, timeout: float = 4.0) -> str | None:
    if sys.platform != "win32":
        return None
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True,
            text=True,
            timeout=timeout,
            creationflags=CREATE_NO_WINDOW,
        )
        if res.returncode == 0:
            return res.stdout.strip()
        return None
    except Exception:
        return None


def _get_windows_brightness() -> int | None:
    out = _run_hidden_powershell(
        "(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightness | Select-Object -First 1).CurrentBrightness"
    )
    if not out:
        return None
    try:
        val = int(out.splitlines()[0].strip())
        return max(0, min(100, val))
    except ValueError:
        return None


def _set_windows_brightness(level: int) -> bool:
    clamped = max(0, min(100, int(level)))
    out = _run_hidden_powershell(
        f"(Get-WmiObject -Namespace root/WMI -Class WmiMonitorBrightnessMethods | Select-Object -First 1).WmiSetBrightness(1, {clamped}); Write-Output 'OK'"
    )
    return bool(out and "OK" in out)


def _lock_windows() -> bool:
    if sys.platform != "win32":
        return False
    try:
        return bool(ctypes.windll.user32.LockWorkStation())  # type: ignore[attr-defined]
    except Exception:
        return False


def _sleep_windows() -> bool:
    if sys.platform != "win32":
        return False
    try:
        # SetSuspendState(Hibernate=0, ForceCritical=1, DisableWakeEvent=0)
        return bool(ctypes.windll.powrprof.SetSuspendState(0, 1, 0))  # type: ignore[attr-defined]
    except Exception:
        return False


def _run_shutdown_cmd(args: list[str]) -> bool:
    if sys.platform != "win32":
        return False
    try:
        res = subprocess.run(
            ["shutdown", *args],
            capture_output=True,
            timeout=3.0,
            creationflags=CREATE_NO_WINDOW,
        )
        return res.returncode == 0
    except Exception:
        return False


class SystemController:
    """Handles safe Windows power and screen brightness commands."""

    def __init__(
        self,
        *,
        locker: Callable[[], bool] | None = None,
        sleeper: Callable[[], bool] | None = None,
        shutdown_runner: Callable[[list[str]], bool] | None = None,
        brightness_getter: Callable[[], int | None] | None = None,
        brightness_setter: Callable[[int], bool] | None = None,
    ) -> None:
        self._locker = locker or _lock_windows
        self._sleeper = sleeper or _sleep_windows
        self._shutdown_runner = shutdown_runner or _run_shutdown_cmd
        self._brightness_getter = brightness_getter or _get_windows_brightness
        self._brightness_setter = brightness_setter or _set_windows_brightness

    def execute(
        self,
        action: str,
        *,
        value: int | float | None = None,
        confirm: bool = False,
    ) -> dict[str, Any]:
        normalized = action.strip().lower()

        if normalized == "lock":
            ok = bool(self._locker())
            return {
                "type": "system_result",
                "action": "lock",
                "ok": ok,
                "message": "Laptop locked." if ok else "Lock screen is only supported on Windows.",
            }

        if normalized == "sleep":
            if not confirm:
                return {
                    "type": "system_result",
                    "action": "sleep",
                    "ok": False,
                    "message": "Confirmation required before sleeping laptop.",
                }
            ok = bool(self._sleeper())
            return {
                "type": "system_result",
                "action": "sleep",
                "ok": ok,
                "message": "Putting laptop to sleep..." if ok else "Sleep is only supported on Windows.",
            }

        if normalized == "restart":
            if not confirm:
                return {
                    "type": "system_result",
                    "action": "restart",
                    "ok": False,
                    "message": "Confirmation required before restarting laptop.",
                }
            ok = bool(self._shutdown_runner(["/r", "/t", "5"]))
            return {
                "type": "system_result",
                "action": "restart",
                "ok": ok,
                "message": (
                    "Restarting laptop in 5 seconds (tap Cancel to abort)."
                    if ok
                    else "Restart is only supported on Windows."
                ),
            }

        if normalized == "shutdown":
            if not confirm:
                return {
                    "type": "system_result",
                    "action": "shutdown",
                    "ok": False,
                    "message": "Confirmation required before shutting down laptop.",
                }
            ok = bool(self._shutdown_runner(["/s", "/t", "5"]))
            return {
                "type": "system_result",
                "action": "shutdown",
                "ok": ok,
                "message": (
                    "Shutting down laptop in 5 seconds (tap Cancel to abort)."
                    if ok
                    else "Shutdown is only supported on Windows."
                ),
            }

        if normalized == "cancel_shutdown":
            ok = bool(self._shutdown_runner(["/a"]))
            return {
                "type": "system_result",
                "action": "cancel_shutdown",
                "ok": ok,
                "message": (
                    "Scheduled restart/shutdown canceled."
                    if ok
                    else "No scheduled shutdown to cancel."
                ),
            }

        if normalized == "brightness_get":
            level = self._brightness_getter()
            if level is None:
                return {
                    "type": "system_result",
                    "action": "brightness_get",
                    "ok": False,
                    "message": "Brightness control not supported by this display.",
                }
            return {
                "type": "system_result",
                "action": "brightness_get",
                "ok": True,
                "brightness": level,
                "message": f"Brightness: {level}%",
            }

        if normalized in ("brightness_up", "brightness_down"):
            step = 10 if normalized == "brightness_up" else -10
            current = self._brightness_getter()
            if current is None:
                return {
                    "type": "system_result",
                    "action": normalized,
                    "ok": False,
                    "message": "Brightness control not supported by this display.",
                }
            target = max(0, min(100, current + step))
            ok = bool(self._brightness_setter(target))
            return {
                "type": "system_result",
                "action": normalized,
                "ok": ok,
                "brightness": target if ok else current,
                "message": (
                    f"Brightness set to {target}%."
                    if ok
                    else "Could not change display brightness."
                ),
            }

        if normalized == "brightness_set":
            if not isinstance(value, (int, float)) or isinstance(value, bool):
                raise ValueError("system.value must be a number between 0 and 100")
            target = max(0, min(100, int(round(value))))
            ok = bool(self._brightness_setter(target))
            return {
                "type": "system_result",
                "action": "brightness_set",
                "ok": ok,
                "brightness": target if ok else None,
                "message": (
                    f"Brightness set to {target}%."
                    if ok
                    else "Brightness control not supported by this display."
                ),
            }

        raise ValueError(f"Unsupported system action: {action!r}")
