from __future__ import annotations

import hashlib
import hmac
import json
import math
import os
import secrets
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable


MAX_FAILED_ATTEMPTS = 5
LOCKOUT_SECONDS = 60.0
MAX_REMEMBERED_DEVICES = 20
MAX_DEVICE_NAME_LENGTH = 48


def default_paired_devices_path() -> Path:
    """Return the per-user config file path for remembered paired devices."""
    if sys.platform == "win32":
        appdata = os.environ.get("APPDATA")
        if appdata:
            return Path(appdata) / "DigitalKeyboard" / "paired_devices.json"
        return Path.home() / ".digital-keyboard" / "paired_devices.json"

    xdg = os.environ.get("XDG_CONFIG_HOME")
    if xdg:
        return Path(xdg) / "digital-keyboard" / "paired_devices.json"
    return Path.home() / ".config" / "digital-keyboard" / "paired_devices.json"


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _sanitize_device_name(name: str | None) -> str:
    if not isinstance(name, str):
        return "Phone"
    printable = "".join(ch for ch in name.strip() if ch.isprintable())
    cleaned = " ".join(printable.split())[:MAX_DEVICE_NAME_LENGTH].strip()
    return cleaned or "Phone"


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass(frozen=True)
class PairedDevice:
    id: str
    name: str
    token_hash: str
    paired_at: str
    last_seen: str

    def to_dict(self) -> dict[str, str]:
        return {
            "id": self.id,
            "name": self.name,
            "token_hash": self.token_hash,
            "paired_at": self.paired_at,
            "last_seen": self.last_seen,
        }

    @classmethod
    def from_dict(cls, data: dict[str, object]) -> PairedDevice | None:
        dev_id = data.get("id")
        name = data.get("name")
        token_hash = data.get("token_hash")
        paired_at = data.get("paired_at")
        last_seen = data.get("last_seen")
        if (
            not isinstance(dev_id, str)
            or not dev_id
            or not isinstance(token_hash, str)
            or len(token_hash) != 64
        ):
            return None
        now = _utc_now_iso()
        return cls(
            id=dev_id,
            name=_sanitize_device_name(name if isinstance(name, str) else "Phone"),
            token_hash=token_hash,
            paired_at=paired_at if isinstance(paired_at, str) and paired_at else now,
            last_seen=last_seen if isinstance(last_seen, str) and last_seen else now,
        )


@dataclass(frozen=True)
class AuthOutcome:
    ok: bool
    token: str | None = None
    reason: str | None = None
    attempts_left: int | None = None
    retry_after: int | None = None
    via_pin: bool = False
    remembered: bool = False
    device_id: str | None = None
    device_name: str = "Phone"


class AuthManager:
    """Manages 6-digit PIN pairing, attempt lockouts, ephemeral sessions, and remembered phones.

    Remembered phone tokens are persisted as SHA-256 hashes (never plaintext) so
    trusted phones can reconnect across agent restarts without re-entering the PIN.
    """

    def __init__(
        self,
        *,
        max_attempts: int = MAX_FAILED_ATTEMPTS,
        lockout_seconds: float = LOCKOUT_SECONDS,
        clock: Callable[[], float] = time.monotonic,
        pin: str | None = None,
        storage_path: Path | None = None,
    ) -> None:
        self._max_attempts = max_attempts
        self._lockout_seconds = lockout_seconds
        self._clock = clock
        self._pin = pin if pin is not None else self._generate_pin()
        self._active_token: str | None = None
        self._active_device_name: str = "Phone"
        self._failed_attempts = 0
        self._locked_until = 0.0
        self._storage_path = storage_path
        self._remembered: list[PairedDevice] = []
        if self._storage_path is not None:
            self._load_remembered()

    @staticmethod
    def _generate_pin() -> str:
        return f"{secrets.randbelow(1_000_000):06d}"

    @property
    def pin(self) -> str:
        return self._pin

    @property
    def formatted_pin(self) -> str:
        return f"{self._pin[:3]} {self._pin[3:]}"

    @property
    def active_token(self) -> str | None:
        return self._active_token

    @property
    def storage_path(self) -> Path | None:
        return self._storage_path

    @property
    def paired_devices(self) -> list[PairedDevice]:
        return list(self._remembered)

    def _load_remembered(self) -> None:
        if self._storage_path is None or not self._storage_path.is_file():
            self._remembered = []
            return
        try:
            raw = json.loads(self._storage_path.read_text(encoding="utf-8"))
        except Exception:
            self._remembered = []
            return

        items = raw.get("devices") if isinstance(raw, dict) else None
        if not isinstance(items, list):
            self._remembered = []
            return

        loaded: list[PairedDevice] = []
        for entry in items:
            if isinstance(entry, dict):
                device = PairedDevice.from_dict(entry)
                if device is not None:
                    loaded.append(device)
        self._remembered = loaded[-MAX_REMEMBERED_DEVICES:]

    def _save_remembered(self) -> None:
        if self._storage_path is None:
            return
        try:
            self._storage_path.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                "version": 1,
                "devices": [dev.to_dict() for dev in self._remembered],
            }
            tmp_path = self._storage_path.with_suffix(".json.tmp")
            tmp_path.write_text(
                json.dumps(payload, indent=2),
                encoding="utf-8",
            )
            if sys.platform != "win32":
                try:
                    os.chmod(tmp_path, 0o600)
                except OSError:
                    pass
            os.replace(tmp_path, self._storage_path)
        except OSError:
            # Disk errors must never crash auth flow
            pass

    def remaining_lockout(self) -> int:
        now = self._clock()
        if now < self._locked_until:
            return max(1, math.ceil(self._locked_until - now))
        return 0

    def is_locked(self) -> bool:
        return self.remaining_lockout() > 0

    def rotate_pin(self) -> str:
        """Generate a fresh 6-digit PIN, reset lockouts, and revoke ephemeral session."""
        self._pin = self._generate_pin()
        self._failed_attempts = 0
        self._locked_until = 0.0
        self._active_token = None
        return self._pin

    def revoke_session(self) -> None:
        """Invalidate the active ephemeral session token."""
        self._active_token = None

    def forget_device(self, device_id: str) -> bool:
        """Remove one remembered phone by its ID."""
        before = len(self._remembered)
        self._remembered = [d for d in self._remembered if d.id != device_id]
        if len(self._remembered) != before:
            self._save_remembered()
            return True
        return False

    def rename_device(self, device_id: str, new_name: str) -> PairedDevice | None:
        """Rename one remembered phone by its ID."""
        cleaned = _sanitize_device_name(new_name)
        for idx, dev in enumerate(self._remembered):
            if dev.id == device_id:
                updated = PairedDevice(
                    id=dev.id,
                    name=cleaned,
                    token_hash=dev.token_hash,
                    paired_at=dev.paired_at,
                    last_seen=dev.last_seen,
                )
                self._remembered[idx] = updated
                self._save_remembered()
                return updated
        return None

    def get_device_id_for_token(self, token: str) -> str | None:
        """Return the remembered device ID matching token, or None if ephemeral/invalid."""
        if not token:
            return None
        candidate_hash = _hash_token(token)
        for dev in self._remembered:
            if hmac.compare_digest(candidate_hash, dev.token_hash):
                return dev.id
        return None

    def forget_all_devices(self) -> int:
        """Forget all remembered phones and clear any active ephemeral session."""
        count = len(self._remembered)
        self._remembered = []
        self._active_token = None
        self._save_remembered()
        return count

    def verify_pin(
        self,
        candidate: str,
        *,
        remember: bool = False,
        device_name: str | None = None,
    ) -> AuthOutcome:
        remaining = self.remaining_lockout()
        if remaining > 0:
            return AuthOutcome(
                ok=False,
                reason="locked",
                attempts_left=0,
                retry_after=remaining,
            )

        cleaned = "".join(ch for ch in candidate if ch.isdigit())
        if len(cleaned) == 6 and hmac.compare_digest(cleaned, self._pin):
            self._failed_attempts = 0
            self._locked_until = 0.0
            token = secrets.token_urlsafe(32)
            label = _sanitize_device_name(device_name)

            if remember:
                now = _utc_now_iso()
                device = PairedDevice(
                    id=secrets.token_hex(8),
                    name=label,
                    token_hash=_hash_token(token),
                    paired_at=now,
                    last_seen=now,
                )
                self._remembered.append(device)
                if len(self._remembered) > MAX_REMEMBERED_DEVICES:
                    self._remembered = self._remembered[-MAX_REMEMBERED_DEVICES:]
                self._save_remembered()
                self._active_token = token
                self._active_device_name = label
                return AuthOutcome(
                    ok=True,
                    token=token,
                    via_pin=True,
                    remembered=True,
                    device_id=device.id,
                    device_name=label,
                )

            self._active_token = token
            self._active_device_name = label
            return AuthOutcome(
                ok=True,
                token=token,
                via_pin=True,
                remembered=False,
                device_name=label,
            )

        self._failed_attempts += 1
        attempts_left = max(0, self._max_attempts - self._failed_attempts)
        if self._failed_attempts >= self._max_attempts:
            self._failed_attempts = 0
            self._locked_until = self._clock() + self._lockout_seconds
            return AuthOutcome(
                ok=False,
                reason="locked",
                attempts_left=0,
                retry_after=int(math.ceil(self._lockout_seconds)),
            )

        return AuthOutcome(
            ok=False,
            reason="invalid_pin",
            attempts_left=attempts_left,
        )

    def verify_token(
        self,
        candidate: str,
        *,
        device_name: str | None = None,
    ) -> AuthOutcome:
        """Verify an ephemeral session token or a persisted remembered-device token."""
        if not candidate:
            return AuthOutcome(ok=False, reason="invalid_token")

        candidate_hash = _hash_token(candidate)
        for idx, device in enumerate(self._remembered):
            if hmac.compare_digest(candidate_hash, device.token_hash):
                updated_name = (
                    _sanitize_device_name(device_name)
                    if device_name
                    else device.name
                )
                updated = PairedDevice(
                    id=device.id,
                    name=updated_name,
                    token_hash=device.token_hash,
                    paired_at=device.paired_at,
                    last_seen=_utc_now_iso(),
                )
                self._remembered[idx] = updated
                self._save_remembered()
                self._active_token = candidate
                self._active_device_name = updated_name
                return AuthOutcome(
                    ok=True,
                    token=candidate,
                    via_pin=False,
                    remembered=True,
                    device_id=updated.id,
                    device_name=updated_name,
                )

        if self._active_token is not None and hmac.compare_digest(
            candidate, self._active_token
        ):
            return AuthOutcome(
                ok=True,
                token=self._active_token,
                via_pin=False,
                remembered=False,
                device_name=self._active_device_name,
            )

        return AuthOutcome(ok=False, reason="invalid_token")
