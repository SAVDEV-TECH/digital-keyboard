from __future__ import annotations

import sys
import threading
import time
from typing import Callable


MAX_TOAST_TITLE = 64
MAX_TOAST_MESSAGE = 240


def _play_windows_chime() -> bool:
    if sys.platform != "win32":
        return False
    try:
        import winsound  # type: ignore[import-not-found]

        def _beep_sequence() -> None:
            for freq, dur in ((587, 140), (784, 140), (1046, 260)):
                try:
                    winsound.Beep(freq, dur)
                except Exception:
                    break
                time.sleep(0.05)

        threading.Thread(target=_beep_sequence, daemon=True).start()
        return True
    except Exception:
        return False


class Notifier:
    """Handles Find My Laptop audible chime and desktop toast notifications."""

    def __init__(
        self,
        *,
        chime_fn: Callable[[], bool] | None = None,
        toast_fn: Callable[[str, str], bool] | None = None,
    ) -> None:
        self._chime_fn = chime_fn or _play_windows_chime
        self._toast_fn = toast_fn

    def set_toast_handler(self, handler: Callable[[str, str], bool] | None) -> None:
        self._toast_fn = handler

    def ring_chime(self) -> tuple[bool, str]:
        ok = bool(self._chime_fn())
        if self._toast_fn is not None:
            try:
                self._toast_fn("Find My Laptop", "Pinged from your paired phone!")
            except Exception:
                pass
        if ok:
            return True, "Ringing chime on laptop speakers!"
        return True, "Sent Find My Laptop alert to laptop window."

    def send_toast(self, message: str, *, title: str = "Phone Message") -> tuple[bool, str]:
        if not isinstance(message, str) or not message.strip():
            raise ValueError("Notification message cannot be empty")
        clean_msg = " ".join(message.strip().split())[:MAX_TOAST_MESSAGE]
        clean_title = (
            " ".join(title.strip().split())[:MAX_TOAST_TITLE]
            if isinstance(title, str) and title.strip()
            else "Phone Message"
        )
        if self._toast_fn is not None:
            try:
                self._toast_fn(clean_title, clean_msg)
            except Exception:
                pass
        return True, f"Sent notification to laptop: \"{clean_msg}\""
