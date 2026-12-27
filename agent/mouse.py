from __future__ import annotations

from typing import Any, Protocol


ALLOWED_BUTTONS: frozenset[str] = frozenset({"left", "right", "middle"})
MAX_MOVE_DELTA = 2000.0
MAX_SCROLL_DELTA = 50.0


class MouseBackend(Protocol):
    def move(self, dx: int | float, dy: int | float) -> None: ...
    def press(self, button: Any) -> None: ...
    def release(self, button: Any) -> None: ...
    def click(self, button: Any, count: int = 1) -> None: ...
    def scroll(self, dx: int | float, dy: int | float) -> None: ...


def _build_pynput_button_map() -> dict[str, Any]:
    from pynput.mouse import Button

    return {
        "left": Button.left,
        "right": Button.right,
        "middle": Button.middle,
    }


def _clamp(value: float, limit: float) -> float:
    if value > limit:
        return limit
    if value < -limit:
        return -limit
    return value


class MouseController:
    """Relative mouse movement, click/drag, and scroll controller."""

    def __init__(
        self,
        backend: MouseBackend | None = None,
        button_map: dict[str, Any] | None = None,
    ) -> None:
        self._backend = backend
        self._button_map = button_map
        self._held_buttons: list[str] = []

    def _ensure_backend(self) -> tuple[MouseBackend, dict[str, Any]]:
        if self._backend is None:
            from pynput.mouse import Controller

            self._backend = Controller()
        if self._button_map is None:
            self._button_map = _build_pynput_button_map()
        return self._backend, self._button_map

    @property
    def held_buttons(self) -> list[str]:
        return list(self._held_buttons)

    def _resolve_button(self, name: str) -> tuple[str, Any]:
        normalized = name.strip().lower()
        if normalized not in ALLOWED_BUTTONS:
            raise ValueError(f"Mouse button not allowed: {name!r}")
        _, button_map = self._ensure_backend()
        return normalized, button_map[normalized]

    def move(self, dx: float, dy: float) -> None:
        clamped_x = _clamp(float(dx), MAX_MOVE_DELTA)
        clamped_y = _clamp(float(dy), MAX_MOVE_DELTA)
        if clamped_x == 0 and clamped_y == 0:
            return
        backend, _ = self._ensure_backend()
        backend.move(clamped_x, clamped_y)

    def move_to(self, x: int, y: int) -> None:
        clamped_x = max(-20_000, min(20_000, int(x)))
        clamped_y = max(-20_000, min(20_000, int(y)))
        backend, _ = self._ensure_backend()
        backend.position = (clamped_x, clamped_y)  # type: ignore[attr-defined]

    def click_at(self, x: int, y: int, action: str = "click") -> None:
        self.move_to(x, y)
        backend, button_map = self._ensure_backend()
        normalized = action.strip().lower()
        if normalized == "move":
            return
        if normalized == "click":
            backend.click(button_map["left"], 1)
        elif normalized == "double_click":
            backend.click(button_map["left"], 2)
        elif normalized == "right_click":
            backend.click(button_map["right"], 1)
        else:
            raise ValueError(f"Unsupported absolute mouse action: {action!r}")

    def click(self, button: str = "left", action: str = "click") -> None:
        normalized, resolved = self._resolve_button(button)
        backend, _ = self._ensure_backend()

        if action == "click":
            backend.click(resolved, 1)
        elif action == "down":
            if normalized not in self._held_buttons:
                backend.press(resolved)
                self._held_buttons.append(normalized)
        elif action == "up":
            if normalized in self._held_buttons:
                self._held_buttons.remove(normalized)
            backend.release(resolved)
        else:
            raise ValueError(f"Unsupported mouse action: {action!r}")

    def scroll(self, dx: float = 0.0, dy: float = 0.0) -> None:
        clamped_x = _clamp(float(dx), MAX_SCROLL_DELTA)
        clamped_y = _clamp(float(dy), MAX_SCROLL_DELTA)
        if clamped_x == 0 and clamped_y == 0:
            return
        backend, _ = self._ensure_backend()
        backend.scroll(clamped_x, clamped_y)

    def release_all(self) -> None:
        """Release every held mouse button on disconnect."""
        if not self._held_buttons:
            return
        buttons_to_release = list(reversed(self._held_buttons))
        self._held_buttons.clear()
        try:
            backend, _ = self._ensure_backend()
        except Exception:
            return
        for name in buttons_to_release:
            try:
                _, resolved = self._resolve_button(name)
                backend.release(resolved)
            except Exception:
                pass
