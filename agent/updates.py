from __future__ import annotations

import json
import urllib.request
from typing import Any, Callable


GITHUB_LATEST_RELEASE_API = (
    "https://api.github.com/repos/SAVDEV-TECH/digital-keyboard/releases/latest"
)
RELEASES_PAGE_URL = "https://github.com/SAVDEV-TECH/digital-keyboard/releases"


def parse_semver(tag: str) -> tuple[int, ...]:
    cleaned = tag.strip().lstrip("vV").split("-", 1)[0]
    parts: list[int] = []
    for piece in cleaned.split("."):
        digits = "".join(ch for ch in piece if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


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


class UpdateChecker:
    """Checks GitHub Releases for a newer standalone DigitalKeyboard.exe."""

    def __init__(
        self,
        *,
        current_version: str,
        fetcher: Callable[[], dict[str, Any]] | None = None,
    ) -> None:
        self._current_version = current_version
        self._fetcher = fetcher or _default_fetch_latest

    @property
    def current_version(self) -> str:
        return self._current_version

    def check(self) -> dict[str, Any]:
        try:
            payload = self._fetcher()
        except Exception:
            return {
                "ok": False,
                "current_version": self._current_version,
                "latest_version": None,
                "update_available": False,
                "release_url": RELEASES_PAGE_URL,
                "download_url": None,
                "message": "Could not reach GitHub (offline or no internet).",
            }

        raw_tag = str(payload.get("tag_name") or "").strip()
        if not raw_tag:
            return {
                "ok": False,
                "current_version": self._current_version,
                "latest_version": None,
                "update_available": False,
                "release_url": RELEASES_PAGE_URL,
                "download_url": None,
                "message": "No releases found.",
            }

        latest_version = raw_tag.lstrip("vV")
        update_available = parse_semver(latest_version) > parse_semver(
            self._current_version
        )
        release_url = str(payload.get("html_url") or RELEASES_PAGE_URL)
        download_url: str | None = None
        assets = payload.get("assets")
        if isinstance(assets, list):
            for asset in assets:
                if (
                    isinstance(asset, dict)
                    and str(asset.get("name", "")).lower().endswith(".exe")
                    and isinstance(asset.get("browser_download_url"), str)
                ):
                    download_url = asset["browser_download_url"]
                    break

        return {
            "ok": True,
            "current_version": self._current_version,
            "latest_version": latest_version,
            "update_available": update_available,
            "release_url": release_url,
            "download_url": download_url,
            "message": (
                f"Update available: v{latest_version} (you have v{self._current_version})."
                if update_available
                else f"You are up to date (v{self._current_version})."
            ),
        }
