from __future__ import annotations

import math
import threading
import time
from typing import Any, Callable


ALLOWED_TIMER_ACTIONS: frozenset[str] = frozenset({"sleep", "lock", "restart", "shutdown"})
MIN_DELAY_SECONDS = 5
MAX_DELAY_SECONDS = 12 * 60 * 60  # 12 hours


class PowerScheduler:
    """Schedules a single cancellable countdown timer for laptop sleep/lock/restart/shutdown."""

    def __init__(
        self,
        *,
        executor: Callable[[str], None],
        clock: Callable[[], float] = time.monotonic,
        on_fired: Callable[[str], None] | None = None,
    ) -> None:
        self._executor = executor
        self._clock = clock
        self._on_fired = on_fired
        self._lock = threading.Lock()
        self._timer: threading.Timer | None = None
        self._action: str | None = None
        self._deadline: float = 0.0

    def _clear_locked(self) -> None:
        if self._timer is not None:
            self._timer.cancel()
            self._timer = None
        self._action = None
        self._deadline = 0.0

    def _fire(self, action: str) -> None:
        with self._lock:
            if self._action != action:
                return
            self._timer = None
            self._action = None
            self._deadline = 0.0
        try:
            self._executor(action)
        finally:
            if self._on_fired is not None:
                try:
                    self._on_fired(action)
                except Exception:
                    pass

    def schedule(self, action: str, delay_seconds: int | float) -> dict[str, Any]:
        normalized = action.strip().lower()
        if normalized not in ALLOWED_TIMER_ACTIONS:
            raise ValueError(f"Unsupported timer action: {action!r}")
        if not isinstance(delay_seconds, (int, float)) or isinstance(delay_seconds, bool):
            raise ValueError("Timer delay must be a number")

        seconds = int(round(delay_seconds))
        if seconds < MIN_DELAY_SECONDS or seconds > MAX_DELAY_SECONDS:
            raise ValueError(
                f"Timer must be between {MIN_DELAY_SECONDS}s and {MAX_DELAY_SECONDS // 3600} hours"
            )

        with self._lock:
            self._clear_locked()
            self._action = normalized
            self._deadline = self._clock() + seconds
            timer = threading.Timer(seconds, self._fire, args=(normalized,))
            timer.daemon = True
            self._timer = timer
            timer.start()

        mins_label = (
            f"{seconds // 60} min" if seconds >= 60 and seconds % 60 == 0 else f"{seconds}s"
        )
        return {
            "type": "timer_status",
            "active": True,
            "action": normalized,
            "remaining_seconds": seconds,
            "message": f"Scheduled {normalized} in {mins_label}.",
        }

    def cancel(self) -> dict[str, Any]:
        with self._lock:
            was_active = self._action is not None
            self._clear_locked()
        return {
            "type": "timer_status",
            "active": False,
            "action": None,
            "remaining_seconds": 0,
            "message": "Scheduled timer canceled." if was_active else "No active timer.",
        }

    def status(self) -> dict[str, Any]:
        with self._lock:
            if self._action is None:
                return {
                    "type": "timer_status",
                    "active": False,
                    "action": None,
                    "remaining_seconds": 0,
                    "message": "No active timer.",
                }
            remaining = max(0, int(math.ceil(self._deadline - self._clock())))
            action = self._action
        return {
            "type": "timer_status",
            "active": remaining > 0,
            "action": action if remaining > 0 else None,
            "remaining_seconds": remaining,
            "message": (
                f"{action.capitalize()} in {remaining}s."
                if remaining > 0
                else "No active timer."
            ),
        }
