from __future__ import annotations

import hmac
import math
import secrets
import time
from dataclasses import dataclass
from typing import Callable


MAX_FAILED_ATTEMPTS = 5
LOCKOUT_SECONDS = 60.0


@dataclass(frozen=True)
class AuthOutcome:
    ok: bool
    token: str | None = None
    reason: str | None = None
    attempts_left: int | None = None
    retry_after: int | None = None
    via_pin: bool = False


class AuthManager:
    """Manages 6-digit PIN pairing, attempt lockouts, and active session token.

    Tokens live in memory only so restarting the agent automatically expires
    previous sessions. Only one session token is active at a time.
    """

    def __init__(
        self,
        *,
        max_attempts: int = MAX_FAILED_ATTEMPTS,
        lockout_seconds: float = LOCKOUT_SECONDS,
        clock: Callable[[], float] = time.monotonic,
        pin: str | None = None,
    ) -> None:
        self._max_attempts = max_attempts
        self._lockout_seconds = lockout_seconds
        self._clock = clock
        self._pin = pin if pin is not None else self._generate_pin()
        self._active_token: str | None = None
        self._failed_attempts = 0
        self._locked_until = 0.0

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

    def remaining_lockout(self) -> int:
        now = self._clock()
        if now < self._locked_until:
            return max(1, math.ceil(self._locked_until - now))
        return 0

    def is_locked(self) -> bool:
        return self.remaining_lockout() > 0

    def rotate_pin(self) -> str:
        """Generate a fresh 6-digit PIN, reset lockouts, and revoke current token."""
        self._pin = self._generate_pin()
        self._failed_attempts = 0
        self._locked_until = 0.0
        self._active_token = None
        return self._pin

    def revoke_session(self) -> None:
        """Invalidate the active session token (e.g. Disconnect button clicked)."""
        self._active_token = None

    def verify_pin(self, candidate: str) -> AuthOutcome:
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
            self._active_token = secrets.token_urlsafe(32)
            return AuthOutcome(ok=True, token=self._active_token, via_pin=True)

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

    def verify_token(self, candidate: str) -> AuthOutcome:
        """Verify an existing session token without affecting PIN lockout counts."""
        if (
            candidate
            and self._active_token is not None
            and hmac.compare_digest(candidate, self._active_token)
        ):
            return AuthOutcome(ok=True, token=self._active_token, via_pin=False)
        return AuthOutcome(ok=False, reason="invalid_token")
