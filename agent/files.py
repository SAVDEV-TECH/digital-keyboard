from __future__ import annotations

import os
import re
import sys
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


MAX_UPLOAD_BYTES = 100 * 1024 * 1024  # 100 MB per uploaded file
MAX_DOWNLOAD_BYTES = 500 * 1024 * 1024  # 500 MB per downloaded file
MAX_FILENAME_LENGTH = 120
MAX_RECENT_HISTORY = 20
MAX_BROWSE_ENTRIES = 200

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


def default_browse_roots(download_dir: Path | None = None) -> dict[str, tuple[str, Path]]:
    """Return allowlisted user folders accessible in the two-way file browser."""
    home = Path.home()
    dl_dir = download_dir or default_download_dir()
    return {
        "digital_keyboard": ("Received", dl_dir),
        "downloads": ("Downloads", home / "Downloads"),
        "desktop": ("Desktop", home / "Desktop"),
        "documents": ("Documents", home / "Documents"),
        "pictures": ("Pictures", home / "Pictures"),
    }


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
    if size < 1024 * 1024 * 1024:
        return f"{size / (1024 * 1024):.1f} MB"
    return f"{size / (1024 * 1024 * 1024):.2f} GB"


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
    """Handles authenticated Phone->Laptop uploads and sandboxed Laptop->Phone browsing/downloads."""

    def __init__(
        self,
        *,
        download_dir: Path | None = None,
        browse_roots: dict[str, tuple[str, Path]] | None = None,
        max_bytes: int = MAX_UPLOAD_BYTES,
        max_download_bytes: int = MAX_DOWNLOAD_BYTES,
    ) -> None:
        self._download_dir = download_dir or default_download_dir()
        self._browse_roots = (
            browse_roots
            if browse_roots is not None
            else default_browse_roots(self._download_dir)
        )
        self._max_bytes = max_bytes
        self._max_download_bytes = max_download_bytes
        self._recent: list[ReceivedFile] = []

    @property
    def download_dir(self) -> Path:
        return self._download_dir

    @property
    def recent_files(self) -> list[ReceivedFile]:
        return list(self._recent)

    def available_roots(self) -> list[dict[str, str]]:
        return [
            {"id": root_id, "label": label}
            for root_id, (label, _path) in self._browse_roots.items()
        ]

    def _resolve_sandboxed_path(self, root_id: str, rel_path: str = "") -> tuple[Path, Path]:
        normalized_root = root_id.strip().lower()
        if normalized_root not in self._browse_roots:
            raise ValueError(f"Folder root not allowed: {root_id!r}")

        _, root_path = self._browse_roots[normalized_root]
        if normalized_root == "digital_keyboard":
            root_path.mkdir(parents=True, exist_ok=True)
        resolved_root = root_path.resolve()

        cleaned_rel = (rel_path or "").replace("\\", "/").strip("/")
        if not cleaned_rel:
            return resolved_root, resolved_root

        parts = [p for p in cleaned_rel.split("/") if p]
        for part in parts:
            if part in (".", "..") or "\x00" in part:
                raise PermissionError("Path traversal is not allowed")

        candidate = (resolved_root / Path(*parts)).resolve()
        if not candidate.is_relative_to(resolved_root):
            raise PermissionError("Path escapes allowed folder root")
        return resolved_root, candidate

    def browse(self, root_id: str, rel_path: str = "") -> dict[str, Any]:
        resolved_root, target = self._resolve_sandboxed_path(root_id, rel_path)
        if not target.exists():
            return {
                "ok": True,
                "root": root_id,
                "roots": self.available_roots(),
                "path": "",
                "parent": None,
                "entries": [],
            }
        if not target.is_dir():
            raise ValueError("Requested path is not a folder")

        current_rel = (
            ""
            if target == resolved_root
            else target.relative_to(resolved_root).as_posix()
        )
        parent_rel: str | None = None
        if current_rel:
            parent_p = Path(current_rel).parent.as_posix()
            parent_rel = "" if parent_p == "." else parent_p

        dirs: list[tuple[str, dict[str, Any]]] = []
        files: list[tuple[float, dict[str, Any]]] = []

        try:
            with os.scandir(target) as it:
                for entry in it:
                    name = entry.name
                    if name.startswith("."):
                        continue
                    try:
                        # Skip symlinks that point outside the allowed root
                        entry_resolved = Path(entry.path).resolve()
                        if not entry_resolved.is_relative_to(resolved_root):
                            continue
                        st = entry.stat()
                        rel_entry = (
                            f"{current_rel}/{name}" if current_rel else name
                        )
                        mtime = datetime.fromtimestamp(
                            st.st_mtime, tz=timezone.utc
                        ).isoformat(timespec="seconds")
                        if entry.is_dir():
                            dirs.append(
                                (
                                    name.lower(),
                                    {
                                        "name": name,
                                        "path": rel_entry,
                                        "is_dir": True,
                                        "size": 0,
                                        "size_label": "",
                                        "modified_at": mtime,
                                    },
                                )
                            )
                        elif entry.is_file():
                            files.append(
                                (
                                    st.st_mtime,
                                    {
                                        "name": name,
                                        "path": rel_entry,
                                        "is_dir": False,
                                        "size": st.st_size,
                                        "size_label": format_byte_size(st.st_size),
                                        "modified_at": mtime,
                                    },
                                )
                            )
                    except OSError:
                        continue
        except OSError as exc:
            raise ValueError(f"Could not read folder: {exc}") from exc

        dirs.sort(key=lambda item: item[0])
        files.sort(key=lambda item: item[0], reverse=True)
        combined = [d for _, d in dirs] + [f for _, f in files]

        return {
            "ok": True,
            "root": root_id,
            "roots": self.available_roots(),
            "path": current_rel,
            "parent": parent_rel,
            "entries": combined[:MAX_BROWSE_ENTRIES],
            "truncated": len(combined) > MAX_BROWSE_ENTRIES,
        }

    def resolve_download_file(self, root_id: str, rel_path: str) -> Path:
        if not rel_path or not rel_path.strip("/\\"):
            raise ValueError("File path is required")
        _, target = self._resolve_sandboxed_path(root_id, rel_path)
        if not target.exists() or not target.is_file():
            raise FileNotFoundError("File not found")
        size = target.stat().st_size
        if size > self._max_download_bytes:
            raise ValueError(
                f"File exceeds download limit of {format_byte_size(self._max_download_bytes)}"
            )
        return target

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
