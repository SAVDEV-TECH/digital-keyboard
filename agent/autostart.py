from __future__ import annotations

import sys
from pathlib import Path
from typing import Any


RUN_KEY_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"
APP_VALUE_NAME = "DigitalKeyboard"


def is_autostart_supported() -> bool:
    """Return True on Windows where HKCU Run registry autostart is supported."""
    return sys.platform == "win32"


def get_launch_command(*, minimized: bool = True) -> str:
    """Return the command registered in HKCU Run to launch the agent at sign-in."""
    flag = " --minimized" if minimized else ""
    if getattr(sys, "frozen", False):
        return f'"{sys.executable}"{flag}'
    main_script = Path(__file__).resolve().parent / "main.py"
    return f'"{sys.executable}" "{main_script}"{flag}'


def _load_winreg(reg_module: Any = None) -> Any | None:
    if reg_module is not None:
        return reg_module
    if not is_autostart_supported():
        return None
    try:
        import winreg  # type: ignore[import-not-found]

        return winreg
    except Exception:
        return None


def is_autostart_enabled(*, reg_module: Any = None) -> bool:
    """Check whether DigitalKeyboard is registered to start with Windows."""
    winreg = _load_winreg(reg_module)
    if winreg is None:
        return False
    try:
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            RUN_KEY_PATH,
            0,
            winreg.KEY_READ,
        ) as key:
            value, _ = winreg.QueryValueEx(key, APP_VALUE_NAME)
            return isinstance(value, str) and bool(value.strip())
    except FileNotFoundError:
        return False
    except OSError:
        return False


def set_autostart_enabled(
    enabled: bool,
    *,
    command: str | None = None,
    minimized: bool = True,
    reg_module: Any = None,
) -> bool:
    """Enable or disable Start with Windows in the current user's Run registry key."""
    winreg = _load_winreg(reg_module)
    if winreg is None:
        return False

    try:
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            RUN_KEY_PATH,
            0,
            winreg.KEY_SET_VALUE,
        ) as key:
            if enabled:
                cmd = command or get_launch_command(minimized=minimized)
                winreg.SetValueEx(key, APP_VALUE_NAME, 0, winreg.REG_SZ, cmd)
            else:
                try:
                    winreg.DeleteValue(key, APP_VALUE_NAME)
                except FileNotFoundError:
                    pass
        return True
    except OSError:
        return False
