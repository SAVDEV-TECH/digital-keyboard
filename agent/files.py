from __future__ import annotations

import os
import re
import sys
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path


MAX_UPLOAD_BYTES = 100 * 1024 * 1024  # 100 MB per file
MAX_FILENAME_LENGTH = 120
MAX_RECENT_HISTORY = 20

_INVALID_CHARS_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_WINDOWS_RESERVED_NAMES = frozenset(
    {
        "CON",
        "PRN",
        "AUX",
        "NUL",
        *(f"COM{i}" for i in range(1, 10)),
        *(f"LPT{i}" for i in range(1, 10)),
    }
)


def default_download_dir() -> Path:
    """Return the destination folder for files sent from a paired phone."""
    return Path.home() / "Downloads" / "DigitalKeyboard"


def sanitize_filename(raw_name: str | None) -> str:
    """Sanitize a user-supplied filename so it cannot escape the download directory."""
    if not isinstance(raw_name, str) or not raw_name.strip():
        return "file"

    # Strip any path separators (Windows or POSIX)
    base = raw_name.replace("\\", "/").split("/")[-1].strip()
    base = _INVALID_CHARS_RE.sub("_", base)
    # Prevent hidden dotfiles or trailing dots/spaces (invalid on Windows)
    base = base.lstrip(".").rstrip(" .")
    if not base:
        return "file"

    p = Path(base)
    stem = p.stem or "file"
    suffix = p.suffix[:16]

    if stem.upper() in _WINDOWS_RESERVED_NAMES:
        stem = f"_{stem}"

    max_stem_len = max(1, MAX_FILENAME_LENGTH - len(suffix))
    stem = stem[:max_stem_len].rstrip(" .") or "file"
    return f"{stem}{suffix}"


def format_byte_size(size: int) -> str:
    if size < 1024:
        return f"{size} B"
    if size < 1024 * 1024:
        return f"{size / 1024:.1f} KB"
    return f"{size / (1024 * 1024):.1f} MB"


@dataclass(frozen=True)
class ReceivedFile:
    name: str
    size: int
    path: str
    received_at: str

    def to_dict(self) -> dict[str, object]:
        return {
            "name": self.name,
            "size": self.size,
            "size_label": format_byte_size(self.size),
            "received_at": self.received_at,
        }


class FileReceiver:
    """Receives authenticated file uploads safely into Downloads/DigitalKeyboard."""

    def __init__(
        self,
        *,
        download_dir: Path | None = None,
        max_bytes: int = MAX_UPLOAD_BYTES,
    ) -> None:
        self._download_dir = download_dir or default_download_dir()
        self._max_bytes = max_bytes
        self._recent: list[ReceivedFile] = []

    @property
    def download_dir(self) -> Path:
        return self._download_dir

    @property
    def recent_files(self) -> list[ReceivedFile]:
        return list(self._recent)

    def resolve_unique_path(self, raw_name: str | None) -> Path:
        self._download_dir.mkdir(parents=True, exist_ok=True)
        safe = sanitize_filename(raw_name)
        candidate = self._download_dir / safe
        if not candidate.exists():
            return candidate

        stem = candidate.stem
        suffix = candidate.suffix
        for idx in range(1, 10_000):
            numbered = self._download_dir / f"{stem} ({idx}){suffix}"
            if not numbered.exists():
                return numbered
        raise OSError("Too many identically named files in download folder")

    async def save_stream(
        self,
        raw_name: str | None,
        chunks: AsyncIterator[bytes],
    ) -> ReceivedFile:
        dest = self.resolve_unique_path(raw_name)
        tmp_path = dest.with_name(f".{dest.name}.part")
        total = 0

        try:
            with tmp_path.open("wb") as handle:
                async for chunk in chunks:
                    if not chunk:
                        continue
                    total += len(chunk)
                    if total > self._max_bytes:
                        raise ValueError(
                            f"File exceeds maximum size of {format_byte_size(self._max_bytes)}"
                        )
                    handle.write(chunk)
            os.replace(tmp_path, dest)
        except Exception:
            try:
                if tmp_path.exists():
                    tmp_path.unlink()
            except OSError:
                pass
            raise

        record = ReceivedFile(
            name=dest.name,
            size=total,
            path=str(dest),
            received_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        )
        self._recent.insert(0, record)
        if len(self._recent) > MAX_RECENT_HISTORY:
            self._recent = self._recent[:MAX_RECENT_HISTORY]
        return record

    def open_download_dir(self) -> bool:
        """Open the Downloads/DigitalKeyboard folder in Windows Explorer."""
        try:
            self._download_dir.mkdir(parents=True, exist_ok=True)
            if sys.platform == "win32" and hasattr(os, "startfile"):
                os.startfile(str(self._download_dir))  # type: ignore[attr-defined]
                return True
            return False
        except OSError:
            return False
