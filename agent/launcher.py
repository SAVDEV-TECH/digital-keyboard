from __future__ import annotations

import os
import shutil
import subprocess
import sys
import urllib.parse
import webbrowser
from typing import Callable


MAX_URL_LENGTH = 2048

ALLOWED_APPS: dict[str, str] = {
    "browser": "Default Browser",
    "explorer": "File Explorer",
    "notepad": "Notepad",
    "calculator": "Calculator",
    "terminal": "Terminal",
    "task_manager": "Task Manager",
    "settings": "Windows Settings",
    "paint": "Paint",
    "vscode": "VS Code",
    "snipping_tool": "Snipping Tool",
}


def validate_http_url(raw_url: str) -> str:
    """Validate and normalize an http(s) URL; reject dangerous schemes like file:// or javascript:."""
    if not isinstance(raw_url, str):
        raise ValueError("URL must be a string")
    cleaned = raw_url.strip()
    if not cleaned:
        raise ValueError("URL cannot be empty")
    if len(cleaned) > MAX_URL_LENGTH:
        raise ValueError(f"URL exceeds max length of {MAX_URL_LENGTH}")

    # Convenience: prepend https:// if user typed a bare domain like youtube.com
    if "://" not in cleaned and not cleaned.startswith(("/", "\\")):
        if "." in cleaned.split("/")[0] and ":" not in cleaned.split("/")[0]:
            cleaned = f"https://{cleaned}"

    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError("Only http:// and https:// links are allowed")
    if not parsed.netloc or any(ch.isspace() for ch in cleaned):
        raise ValueError("Invalid URL format")
    return cleaned


def _open_url_default(url: str) -> bool:
    try:
        return bool(webbrowser.open(url, new=2))
    except Exception:
        return False


def _launch_app_default(app_id: str) -> tuple[bool, str]:
    if sys.platform != "win32":
        return False, f"Launching {ALLOWED_APPS[app_id]} is only supported on Windows."

    try:
        if app_id == "browser":
            webbrowser.open("https://www.google.com", new=2)
            return True, "Opened browser."
        if app_id == "explorer":
            subprocess.Popen(["explorer.exe"])
            return True, "Opened File Explorer."
        if app_id == "notepad":
            subprocess.Popen(["notepad.exe"])
            return True, "Opened Notepad."
        if app_id == "calculator":
            subprocess.Popen(["calc.exe"])
            return True, "Opened Calculator."
        if app_id == "terminal":
            if shutil.which("wt.exe"):
                subprocess.Popen(["wt.exe"])
            else:
                subprocess.Popen(["cmd.exe"])
            return True, "Opened Terminal."
        if app_id == "task_manager":
            subprocess.Popen(["taskmgr.exe"])
            return True, "Opened Task Manager."
        if app_id == "paint":
            subprocess.Popen(["mspaint.exe"])
            return True, "Opened Paint."
        if app_id == "settings":
            os.startfile("ms-settings:")  # type: ignore[attr-defined]
            return True, "Opened Windows Settings."
        if app_id == "snipping_tool":
            os.startfile("ms-screenclip:")  # type: ignore[attr-defined]
            return True, "Opened Snipping Tool."
        if app_id == "vscode":
            code_bin = shutil.which("code.cmd") or shutil.which("code")
            if not code_bin:
                return False, "VS Code was not found on PATH."
            subprocess.Popen([code_bin])
            return True, "Opened VS Code."
    except Exception as exc:
        return False, f"Could not open {ALLOWED_APPS[app_id]}: {exc}"

    return False, f"Unsupported app: {app_id}"


class AppLauncher:
    """Safely opens validated http(s) URLs and allowlisted Windows applications."""

    def __init__(
        self,
        *,
        url_opener: Callable[[str], bool] | None = None,
        app_runner: Callable[[str], tuple[bool, str]] | None = None,
    ) -> None:
        self._url_opener = url_opener or _open_url_default
        self._app_runner = app_runner or _launch_app_default

    def open_url(self, raw_url: str) -> tuple[bool, str]:
        safe_url = validate_http_url(raw_url)
        ok = bool(self._url_opener(safe_url))
        if ok:
            return True, f"Opened {safe_url} on laptop."
        return False, "Could not open URL in laptop browser."

    def launch_app(self, app_id: str) -> tuple[bool, str]:
        if not isinstance(app_id, str):
            raise ValueError("app must be a string")
        normalized = app_id.strip().lower()
        if normalized not in ALLOWED_APPS:
            raise ValueError(f"App not allowed: {app_id!r}")
        return self._app_runner(normalized)
