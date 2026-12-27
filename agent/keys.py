from __future__ import annotations

import ctypes
import sys
import time
from typing import Any, Protocol


MAX_TEXT_LENGTH = 5000
MAX_BACKSPACE_COUNT = 5000
MAX_CLIPBOARD_LENGTH = 50_000

SPECIAL_KEY_NAMES: frozenset[str] = frozenset(
    {
        "esc",
        "tab",
        "enter",
        "space",
        "backspace",
        "delete",
        "insert",
        "home",
        "end",
        "page_up",
        "page_down",
        "up",
        "down",
        "left",
        "right",
        "ctrl",
        "alt",
        "shift",
        "win",
        "print_screen",
        "caps_lock",
        "volume_up",
        "volume_down",
        "volume_mute",
        "media_play_pause",
        "media_next",
        "media_previous",
        "equal",
        "minus",
        *(f"f{i}" for i in range(1, 13)),
    }
)

SINGLE_CHAR_KEY_NAMES: frozenset[str] = frozenset(
    list("abcdefghijklmnopqrstuvwxyz0123456789")
)

ALLOWED_KEY_NAMES: frozenset[str] = SPECIAL_KEY_NAMES | SINGLE_CHAR_KEY_NAMES


class KeyboardBackend(Protocol):
    def press(self, key: Any) -> None: ...
    def release(self, key: Any) -> None: ...
    def type(self, text: str) -> None: ...


def _is_basic_ascii_typable(text: str) -> bool:
    """Return True if every character is printable ASCII or tab/newline."""
    for ch in text:
        code = ord(ch)
        if ch in ("\n", "\r", "\t"):
            continue
        if not (0x20 <= code <= 0x7E):
            return False
    return True


def _set_windows_clipboard_unicode(text: str) -> bool:
    """Copy UTF-16LE text to the Windows clipboard using Win32 ctypes."""
    if sys.platform != "win32":
        return False

    CF_UNICODETEXT = 13
    GMEM_MOVEABLE = 0x0002

    user32 = ctypes.windll.user32  # type: ignore[attr-defined]
    kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]

    kernel32.GlobalAlloc.argtypes = [ctypes.c_uint, ctypes.c_size_t]
    kernel32.GlobalAlloc.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
    kernel32.GlobalUnlock.restype = ctypes.c_int
    kernel32.GlobalFree.argtypes = [ctypes.c_void_p]
    kernel32.GlobalFree.restype = ctypes.c_void_p

    user32.OpenClipboard.argtypes = [ctypes.c_void_p]
    user32.OpenClipboard.restype = ctypes.c_int
    user32.EmptyClipboard.argtypes = []
    user32.EmptyClipboard.restype = ctypes.c_int
    user32.SetClipboardData.argtypes = [ctypes.c_uint, ctypes.c_void_p]
    user32.SetClipboardData.restype = ctypes.c_void_p
    user32.CloseClipboard.argtypes = []
    user32.CloseClipboard.restype = ctypes.c_int

    data = text.encode("utf-16-le") + b"\x00\x00"

    opened = False
    for _ in range(5):
        if user32.OpenClipboard(None):
            opened = True
            break
        time.sleep(0.01)

    if not opened:
        return False

    h_mem = None
    try:
        user32.EmptyClipboard()
        h_mem = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(data))
        if not h_mem:
            return False
        ptr = kernel32.GlobalLock(h_mem)
        if not ptr:
            kernel32.GlobalFree(h_mem)
            return False
        try:
            ctypes.memmove(ptr, data, len(data))
        finally:
            kernel32.GlobalUnlock(h_mem)

        if not user32.SetClipboardData(CF_UNICODETEXT, h_mem):
            kernel32.GlobalFree(h_mem)
            return False
        # Ownership of h_mem now belongs to the OS clipboard
        h_mem = None
        return True
    finally:
        user32.CloseClipboard()


def _get_windows_clipboard_unicode() -> str | None:
    """Read UTF-16LE text from the Windows clipboard using Win32 ctypes."""
    if sys.platform != "win32":
        return None

    CF_UNICODETEXT = 13

    user32 = ctypes.windll.user32  # type: ignore[attr-defined]
    kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]

    user32.OpenClipboard.argtypes = [ctypes.c_void_p]
    user32.OpenClipboard.restype = ctypes.c_int
    user32.IsClipboardFormatAvailable.argtypes = [ctypes.c_uint]
    user32.IsClipboardFormatAvailable.restype = ctypes.c_int
    user32.GetClipboardData.argtypes = [ctypes.c_uint]
    user32.GetClipboardData.restype = ctypes.c_void_p
    user32.CloseClipboard.argtypes = []
    user32.CloseClipboard.restype = ctypes.c_int

    kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
    kernel32.GlobalUnlock.restype = ctypes.c_int

    opened = False
    for _ in range(5):
        if user32.OpenClipboard(None):
            opened = True
            break
        time.sleep(0.01)

    if not opened:
        return None

    try:
        if not user32.IsClipboardFormatAvailable(CF_UNICODETEXT):
            return ""
        handle = user32.GetClipboardData(CF_UNICODETEXT)
        if not handle:
            return ""
        ptr = kernel32.GlobalLock(handle)
        if not ptr:
            return ""
        try:
            text = ctypes.wstring_at(ptr)
            return text[:MAX_CLIPBOARD_LENGTH]
        finally:
            kernel32.GlobalUnlock(handle)
    finally:
        user32.CloseClipboard()


def _lock_windows_workstation() -> bool:
    """Lock the Windows workstation directly (Windows blocks synthetic Win+L)."""
    if sys.platform != "win32":
        return False
    try:
        return bool(ctypes.windll.user32.LockWorkStation())  # type: ignore[attr-defined]
    except Exception:
        return False


def _build_pynput_key_map() -> dict[str, Any]:
    from pynput.keyboard import Key

    mapping: dict[str, Any] = {
        "esc": Key.esc,
        "tab": Key.tab,
        "enter": Key.enter,
        "space": Key.space,
        "backspace": Key.backspace,
        "delete": Key.delete,
        "insert": Key.insert,
        "home": Key.home,
        "end": Key.end,
        "page_up": Key.page_up,
        "page_down": Key.page_down,
        "up": Key.up,
        "down": Key.down,
        "left": Key.left,
        "right": Key.right,
        "ctrl": Key.ctrl,
        "alt": Key.alt,
        "shift": Key.shift,
        "win": Key.cmd,
        "print_screen": Key.print_screen,
        "caps_lock": Key.caps_lock,
        "equal": "=",
        "minus": "-",
    }
    media_attrs = {
        "volume_up": "media_volume_up",
        "volume_down": "media_volume_down",
        "volume_mute": "media_volume_mute",
        "media_play_pause": "media_play_pause",
        "media_next": "media_next",
        "media_previous": "media_previous",
    }
    for name, attr in media_attrs.items():
        key_val = getattr(Key, attr, None)
        if key_val is not None:
            mapping[name] = key_val
    for i in range(1, 13):
        mapping[f"f{i}"] = getattr(Key, f"f{i}")
    return mapping


class KeyController:
    """Safe, allowlist-enforced keyboard controller with held-key tracking."""

    def __init__(
        self,
        backend: KeyboardBackend | None = None,
        key_map: dict[str, Any] | None = None,
        clipboard_setter: Any = None,
        clipboard_getter: Any = None,
        workstation_locker: Any = None,
    ) -> None:
        self._backend = backend
        self._key_map = key_map
        self._clipboard_setter = clipboard_setter or _set_windows_clipboard_unicode
        self._clipboard_getter = clipboard_getter or _get_windows_clipboard_unicode
        self._workstation_locker = workstation_locker or _lock_windows_workstation
        self._held_keys: list[str] = []

    def set_clipboard(self, value: str) -> bool:
        """Write text directly to the laptop clipboard (size-limited)."""
        if not isinstance(value, str):
            raise ValueError("Clipboard value must be a string")
        if len(value) > MAX_CLIPBOARD_LENGTH:
            raise ValueError(
                f"Clipboard text exceeds max length of {MAX_CLIPBOARD_LENGTH}"
            )
        return bool(self._clipboard_setter(value))

    def get_clipboard(self) -> str:
        """Read current text from the laptop clipboard (empty string if unavailable)."""
        value = self._clipboard_getter()
        if not isinstance(value, str):
            return ""
        return value[:MAX_CLIPBOARD_LENGTH]

    def _ensure_backend(self) -> tuple[KeyboardBackend, dict[str, Any]]:
        if self._backend is None:
            from pynput.keyboard import Controller

            self._backend = Controller()
        if self._key_map is None:
            self._key_map = _build_pynput_key_map()
        return self._backend, self._key_map

    def resolve_key(self, name: str) -> Any:
        normalized = name.strip().lower()
        if normalized not in ALLOWED_KEY_NAMES:
            raise ValueError(f"Key not allowed: {name!r}")
        _, key_map = self._ensure_backend()
        if normalized in key_map:
            return key_map[normalized]
        return normalized

    @property
    def held_keys(self) -> list[str]:
        return list(self._held_keys)

    def press_key(self, name: str, action: str = "tap") -> None:
        normalized = name.strip().lower()
        resolved = self.resolve_key(normalized)
        backend, _ = self._ensure_backend()

        if action == "down":
            if normalized not in self._held_keys:
                backend.press(resolved)
                self._held_keys.append(normalized)
        elif action == "up":
            if normalized in self._held_keys:
                self._held_keys.remove(normalized)
            backend.release(resolved)
        elif action == "tap":
            backend.press(resolved)
            backend.release(resolved)
        else:
            raise ValueError(f"Unsupported key action: {action!r}")

    def type_text(self, value: str) -> None:
        if not isinstance(value, str):
            raise ValueError("Text value must be a string")
        if len(value) > MAX_TEXT_LENGTH:
            raise ValueError(f"Text exceeds max length of {MAX_TEXT_LENGTH}")
        if not value:
            return

        # Normalize CRLF to LF
        normalized = value.replace("\r\n", "\n").replace("\r", "\n")

        # If a command modifier (Ctrl/Alt/Win) is currently held and the user
        # typed a single letter/digit, press the virtual key so Windows treats
        # it as a shortcut (e.g. Ctrl+C) rather than raw Unicode text.
        if (
            len(normalized) == 1
            and normalized.lower() in SINGLE_CHAR_KEY_NAMES
            and any(mod in self._held_keys for mod in ("ctrl", "alt", "win"))
        ):
            self.press_key(normalized.lower(), "tap")
            return

        # Fallback to clipboard + Ctrl+V for non-ASCII symbols (e.g. ₦) or emoji
        if not _is_basic_ascii_typable(normalized):
            if self._clipboard_setter(normalized):
                self.shortcut(["ctrl", "v"])
                return

        backend, _ = self._ensure_backend()
        lines = normalized.split("\n")
        for idx, segment in enumerate(lines):
            if segment:
                backend.type(segment)
            if idx < len(lines) - 1:
                self.press_key("enter", "tap")

    def backspace(self, count: int = 1) -> None:
        if not isinstance(count, int) or count < 0:
            raise ValueError("Backspace count must be a non-negative integer")
        clamped = min(count, MAX_BACKSPACE_COUNT)
        for _ in range(clamped):
            self.press_key("backspace", "tap")

    def shortcut(self, keys: list[str]) -> None:
        if not keys or not isinstance(keys, list) or len(keys) > 6:
            raise ValueError("Shortcut must contain between 1 and 6 keys")

        normalized = [k.strip().lower() for k in keys]
        for k in normalized:
            if k not in ALLOWED_KEY_NAMES:
                raise ValueError(f"Key not allowed in shortcut: {k!r}")

        # Windows ignores synthetic Win+L; invoke LockWorkStation directly
        if normalized == ["win", "l"] and self._workstation_locker():
            return

        backend, _ = self._ensure_backend()
        resolved = [self.resolve_key(k) for k in normalized]

        if len(resolved) == 1:
            backend.press(resolved[0])
            backend.release(resolved[0])
            return

        modifiers = resolved[:-1]
        final_key = resolved[-1]
        pressed: list[Any] = []
        try:
            for mod in modifiers:
                backend.press(mod)
                pressed.append(mod)
            backend.press(final_key)
            backend.release(final_key)
        finally:
            for mod in reversed(pressed):
                try:
                    backend.release(mod)
                except Exception:
                    pass

    def release_all(self) -> None:
        """Release every currently held key so modifiers never get stuck."""
        if not self._held_keys:
            return
        keys_to_release = list(reversed(self._held_keys))
        self._held_keys.clear()
        try:
            backend, _ = self._ensure_backend()
        except Exception:
            return
        for name in keys_to_release:
            try:
                resolved = self.resolve_key(name)
                backend.release(resolved)
            except Exception:
                pass
