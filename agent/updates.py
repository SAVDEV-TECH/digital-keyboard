from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable


GITHUB_LATEST_RELEASE_API = (
    "https://api.github.com/repos/SAVDEV-TECH/digital-keyboard/releases/latest"
)
RELEASES_PAGE_URL = "https://github.com/SAVDEV-TECH/digital-keyboard/releases"
TRUSTED_GITHUB_HOSTS = frozenset(
    {
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
    }
)
MIN_EXE_BYTES = 512 * 1024  # 512 KB sanity floor for a real PyInstaller Windows .exe


def parse_semver(tag: str) -> tuple[int, ...]:
    cleaned = tag.strip().lstrip("vV").split("-", 1)[0]
    parts: list[int] = []
    for piece in cleaned.split("."):
        digits = "".join(ch for ch in piece if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


def is_trusted_release_url(raw_url: str) -> bool:
    """Allow downloads strictly from HTTPS GitHub Release URLs for this repository."""
    if not isinstance(raw_url, str) or not raw_url.strip():
        return False
    parsed = urllib.parse.urlparse(raw_url.strip())
    if parsed.scheme.lower() != "https":
        return False
    host = (parsed.hostname or "").lower()
    if host not in TRUSTED_GITHUB_HOSTS:
        return False
    if host == "github.com":
        return parsed.path.lower().startswith("/savdev-tech/digital-keyboard/")
    return True


def _default_fetch_latest() -> dict[str, Any]:
    req = urllib.request.Request(
        GITHUB_LATEST_RELEASE_API,
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "DigitalKeyboard-Agent",
        },
    )
    with urllib.request.urlopen(req, timeout=4.0) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _default_download_file(
    url: str,
    dest: Path,
    on_progress: Callable[[int], None] | None = None,
) -> int:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "DigitalKeyboard-Agent"},
    )
    written = 0
    last_pct = -1
    with urllib.request.urlopen(req, timeout=60.0) as resp:
        final_url = resp.geturl()
        if not is_trusted_release_url(final_url):
            raise ValueError(f"Untrusted redirect target: {final_url}")
        total = int(resp.headers.get("Content-Length") or 0)
        with dest.open("wb") as fh:
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                fh.write(chunk)
                written += len(chunk)
                if on_progress is not None and total > 0:
                    pct = min(100, int((written * 100) / total))
                    if pct != last_pct:
                        last_pct = pct
                        on_progress(pct)
    if on_progress is not None and last_pct < 100:
        on_progress(100)
    return written


def build_windows_updater_script(
    *,
    pid: int,
    current_exe: Path,
    staged_exe: Path,
) -> str:
    """Return a self-deleting Windows .cmd script that replaces current_exe in-place and relaunches it."""
    cur = str(current_exe)
    new = str(staged_exe)
    return (
        "@echo off\r\n"
        "setlocal\r\n"
        f'set "TARGET={cur}"\r\n'
        f'set "STAGED={new}"\r\n'
        f"set PID={int(pid)}\r\n"
        "for /L %%i in (1,1,30) do (\r\n"
        '  tasklist /FI "PID eq %PID%" 2>NUL | find /I "%PID%" >NUL\r\n'
        "  if errorlevel 1 goto replace\r\n"
        "  timeout /t 1 /nobreak >NUL\r\n"
        ")\r\n"
        ":replace\r\n"
        "for /L %%j in (1,1,10) do (\r\n"
        '  move /Y "%STAGED%" "%TARGET%" >NUL 2>&1\r\n'
        "  if not errorlevel 1 goto launch\r\n"
        "  timeout /t 1 /nobreak >NUL\r\n"
        ")\r\n"
        ":launch\r\n"
        'start "" "%TARGET%"\r\n'
        'del "%~f0" >NUL 2>&1\r\n'
    )


def _default_launch_cmd(script_path: Path) -> None:
    creationflags = 0
    if sys.platform == "win32":
        creationflags = (
            getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
            | getattr(subprocess, "DETACHED_PROCESS", 0x00000008)
        )
    subprocess.Popen(
        ["cmd.exe", "/c", str(script_path)],
        creationflags=creationflags,
        close_fds=True,
    )


class UpdateChecker:
    """Checks GitHub Releases and performs 1-click in-place self-updates for DigitalKeyboard.exe."""

    def __init__(
        self,
        *,
        current_version: str,
        fetcher: Callable[[], dict[str, Any]] | None = None,
        downloader: Callable[[str, Path, Callable[[int], None] | None], int] | None = None,
        script_launcher: Callable[[Path], None] | None = None,
        min_exe_bytes: int = MIN_EXE_BYTES,
    ) -> None:
        self._current_version = current_version
        self._fetcher = fetcher or _default_fetch_latest
        self._downloader = downloader or _default_download_file
        self._script_launcher = script_launcher or _default_launch_cmd
        self._min_exe_bytes = min_exe_bytes

    @property
    def current_version(self) -> str:
        return self._current_version

    def can_self_update(self) -> bool:
        return sys.platform == "win32" and bool(getattr(sys, "frozen", False))

    def check(self) -> dict[str, Any]:
        try:
            payload = self._fetcher()
        except Exception:
            return {
                "ok": False,
                "current_version": self._current_version,
                "latest_version": None,
                "update_available": False,
                "can_self_update": self.can_self_update(),
                "release_url": RELEASES_PAGE_URL,
                "download_url": None,
                "apk_download_url": None,
                "message": "Could not reach GitHub (offline or no internet).",
            }

        raw_tag = str(payload.get("tag_name") or "").strip()
        if not raw_tag:
            return {
                "ok": False,
                "current_version": self._current_version,
                "latest_version": None,
                "update_available": False,
                "can_self_update": self.can_self_update(),
                "release_url": RELEASES_PAGE_URL,
                "download_url": None,
                "apk_download_url": None,
                "message": "No releases found.",
            }

        latest_version = raw_tag.lstrip("vV")
        update_available = parse_semver(latest_version) > parse_semver(
            self._current_version
        )
        release_url = str(payload.get("html_url") or RELEASES_PAGE_URL)
        download_url: str | None = None
        apk_download_url: str | None = None
        assets = payload.get("assets")
        if isinstance(assets, list):
            for asset in assets:
                if not isinstance(asset, dict):
                    continue
                name = str(asset.get("name", "")).lower()
                url = asset.get("browser_download_url")
                if not isinstance(url, str):
                    continue
                if name.endswith(".exe") and download_url is None:
                    download_url = url
                elif name.endswith(".apk") and apk_download_url is None:
                    apk_download_url = url

        return {
            "ok": True,
            "current_version": self._current_version,
            "latest_version": latest_version,
            "update_available": update_available,
            "can_self_update": self.can_self_update(),
            "release_url": release_url,
            "download_url": download_url,
            "apk_download_url": apk_download_url,
            "message": (
                f"Update available: v{latest_version} (you have v{self._current_version})."
                if update_available
                else f"You are up to date (v{self._current_version})."
            ),
        }

    def apply_windows_update(
        self,
        download_url: str,
        *,
        current_exe: Path | None = None,
        on_progress: Callable[[int], None] | None = None,
        force_frozen_check: bool = True,
    ) -> tuple[bool, str]:
        """Download the new DigitalKeyboard.exe, validate PE header, and launch the atomic replacer."""
        if force_frozen_check and not self.can_self_update():
            return (
                False,
                "In-place auto-update works in the packaged Windows DigitalKeyboard.exe.",
            )
        if not is_trusted_release_url(download_url):
            return False, "Refused untrusted update download URL."

        target_exe = (current_exe or Path(sys.executable)).resolve()
        staged_exe = target_exe.with_name(f"{target_exe.name}.update.tmp")

        try:
            written = self._downloader(download_url, staged_exe, on_progress)
            if written < self._min_exe_bytes or not staged_exe.is_file():
                staged_exe.unlink(missing_ok=True)
                return False, "Downloaded update file looks incomplete. Try again."

            with staged_exe.open("rb") as fh:
                magic = fh.read(2)
            if magic != b"MZ":
                staged_exe.unlink(missing_ok=True)
                return False, "Downloaded file is not a valid Windows executable."

            script_content = build_windows_updater_script(
                pid=os.getpid(),
                current_exe=target_exe,
                staged_exe=staged_exe,
            )
            script_path = Path(tempfile.gettempdir()) / f"dk_update_{os.getpid()}.cmd"
            script_path.write_text(script_content, encoding="utf-8")
            self._script_launcher(script_path)
            return True, "Update downloaded! Restarting Digital Keyboard now…"
        except Exception as exc:
            try:
                staged_exe.unlink(missing_ok=True)
            except OSError:
                pass
            return False, f"Update failed: {exc}"
