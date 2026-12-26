from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

AGENT_DIR = Path(__file__).resolve().parent.parent
if str(AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(AGENT_DIR))

from auth import AuthManager  # noqa: E402
from keys import KeyController, MAX_TEXT_LENGTH  # noqa: E402
from main import AgentController, create_app  # noqa: E402
from mouse import MouseController  # noqa: E402


class FakeKeyboardBackend:
    def __init__(self) -> None:
        self.events: list[tuple[str, Any]] = []

    def press(self, key: Any) -> None:
        self.events.append(("press", key))

    def release(self, key: Any) -> None:
        self.events.append(("release", key))

    def type(self, text: str) -> None:
        self.events.append(("type", text))


class FakeMouseBackend:
    def __init__(self) -> None:
        self.events: list[tuple[str, Any]] = []

    def move(self, dx: int | float, dy: int | float) -> None:
        self.events.append(("move", (dx, dy)))

    def press(self, button: Any) -> None:
        self.events.append(("press", button))

    def release(self, button: Any) -> None:
        self.events.append(("release", button))

    def click(self, button: Any, count: int = 1) -> None:
        self.events.append(("click", (button, count)))

    def scroll(self, dx: int | float, dy: int | float) -> None:
        self.events.append(("scroll", (dx, dy)))


FAKE_KEY_MAP = {
    name: f"KEY_{name.upper()}"
    for name in [
        "esc", "tab", "enter", "space", "backspace", "delete", "insert",
        "home", "end", "page_up", "page_down", "up", "down", "left", "right",
        "ctrl", "alt", "shift", "win", "print_screen", "caps_lock",
        *(f"f{i}" for i in range(1, 13)),
    ]
}

FAKE_BUTTON_MAP = {
    "left": "BTN_LEFT",
    "right": "BTN_RIGHT",
    "middle": "BTN_MIDDLE",
}


def make_test_stack(pin: str = "483920"):
    now = [100.0]
    auth = AuthManager(pin=pin, clock=lambda: now[0])
    kb_backend = FakeKeyboardBackend()
    mouse_backend = FakeMouseBackend()
    clipboard_values: list[str] = []
    locked_calls: list[bool] = []

    def fake_clipboard(text: str) -> bool:
        clipboard_values.append(text)
        return True

    def fake_lock() -> bool:
        locked_calls.append(True)
        return True

    keys = KeyController(
        backend=kb_backend,
        key_map=FAKE_KEY_MAP,
        clipboard_setter=fake_clipboard,
        workstation_locker=fake_lock,
    )
    mouse = MouseController(backend=mouse_backend, button_map=FAKE_BUTTON_MAP)
    controller = AgentController(auth=auth, keys=keys, mouse=mouse)
    app = create_app(controller)
    return {
        "now": now,
        "auth": auth,
        "kb": kb_backend,
        "mouse": mouse_backend,
        "clipboard": clipboard_values,
        "locked_calls": locked_calls,
        "controller": controller,
        "app": app,
    }


def test_pin_lockout_and_recovery():
    now = [0.0]
    auth = AuthManager(pin="123456", clock=lambda: now[0])

    # 4 wrong PINs leave 1 attempt
    for idx in range(4):
        res = auth.verify_pin("000000")
        assert not res.ok
        assert res.reason == "invalid_pin"
        assert res.attempts_left == 4 - idx

    # 5th wrong PIN locks for 60s
    res = auth.verify_pin("000000")
    assert not res.ok
    assert res.reason == "locked"
    assert res.retry_after == 60

    # Even correct PIN is rejected while locked
    now[0] = 30.0
    res = auth.verify_pin("123456")
    assert not res.ok
    assert res.reason == "locked"
    assert res.retry_after == 30

    # Invalid token does NOT affect lockout or succeed
    tok_res = auth.verify_token("stale-token")
    assert not tok_res.ok
    assert tok_res.reason == "invalid_token"

    # After 60s, correct PIN succeeds and issues a token
    now[0] = 61.0
    ok_res = auth.verify_pin("123456")
    assert ok_res.ok
    assert ok_res.token is not None
    assert auth.verify_token(ok_res.token).ok


def test_keys_allowlist_unicode_fallback_and_lock():
    env = make_test_stack()
    keys = env["controller"].keys
    kb = env["kb"]

    # Reject disallowed key names
    with pytest.raises(ValueError):
        keys.press_key("eval(os.system('calc'))")

    with pytest.raises(ValueError):
        keys.shortcut(["ctrl", "nonexistent_key"])

    # Reject oversized text
    with pytest.raises(ValueError):
        keys.type_text("a" * (MAX_TEXT_LENGTH + 1))

    # Basic ASCII with newline types text and taps Enter
    keys.type_text("hello\nworld")
    assert kb.events == [
        ("type", "hello"),
        ("press", "KEY_ENTER"),
        ("release", "KEY_ENTER"),
        ("type", "world"),
    ]

    # Non-ASCII symbol (₦) and emoji use clipboard + Ctrl+V fallback
    kb.events.clear()
    keys.type_text("Price: ₦5,000 🎉")
    assert env["clipboard"] == ["Price: ₦5,000 🎉"]
    assert kb.events == [
        ("press", "KEY_CTRL"),
        ("press", "v"),
        ("release", "v"),
        ("release", "KEY_CTRL"),
    ]

    # Win+L uses workstation locker on Windows
    kb.events.clear()
    keys.shortcut(["win", "l"])
    assert env["locked_calls"] == [True]
    assert kb.events == []


def test_websocket_rejects_unauthenticated_and_handles_full_protocol():
    env = make_test_stack(pin="483920")
    client = TestClient(env["app"])

    # Health endpoint works
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    with client.websocket_connect("/ws") as ws:
        # Unauthenticated commands must be rejected
        ws.send_json({"type": "text", "value": "pwned"})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert env["kb"].events == []

        # Wrong PIN fails
        ws.send_json({"type": "auth", "pin": "111111"})
        fail = ws.receive_json()
        assert fail["type"] == "auth_result"
        assert fail["ok"] is False
        assert fail["attempts_left"] == 4

        # Correct PIN succeeds and returns token
        ws.send_json({"type": "auth", "pin": "483920"})
        ok = ws.receive_json()
        assert ok["type"] == "auth_result"
        assert ok["ok"] is True
        token = ok["token"]
        assert isinstance(token, str) and len(token) > 10

        # Input messages execute without replying; ping replies with pong
        ws.send_json({"type": "text", "value": "hello"})
        ws.send_json({"type": "backspace", "count": 2})
        ws.send_json({"type": "shortcut", "keys": ["ctrl", "c"]})
        ws.send_json({"type": "key", "key": "ctrl", "action": "down"})
        ws.send_json({"type": "mouse_move", "dx": 15, "dy": -8})
        ws.send_json({"type": "mouse_click", "button": "left", "action": "down"})
        ws.send_json({"type": "scroll", "dy": -3})
        ws.send_json({"type": "ping"})

        # Next message from server MUST be pong (confirming input messages had no reply)
        pong = ws.receive_json()
        assert pong == {"type": "pong"}

        assert env["controller"].keys.held_keys == ["ctrl"]
        assert env["controller"].mouse.held_buttons == ["left"]

    # On disconnect, all held keys and mouse buttons MUST be released!
    assert env["controller"].keys.held_keys == []
    assert env["controller"].mouse.held_buttons == []
    assert ("release", "KEY_CTRL") in env["kb"].events
    assert ("release", "BTN_LEFT") in env["mouse"].events

    # Reconnect with stored token without needing PIN
    with client.websocket_connect("/ws") as ws2:
        ws2.send_json({"type": "auth", "token": token})
        reauth = ws2.receive_json()
        assert reauth["ok"] is True
        assert reauth["token"] == token


def test_second_phone_kicks_first_and_releases_held_keys():
    env = make_test_stack(pin="654321")
    client = TestClient(env["app"])

    with client.websocket_connect("/ws") as ws1:
        ws1.send_json({"type": "auth", "pin": "654321"})
        res1 = ws1.receive_json()
        assert res1["ok"] is True
        token1 = res1["token"]

        # Phone 1 holds Shift
        ws1.send_json({"type": "key", "key": "shift", "action": "down"})
        ws1.send_json({"type": "ping"})
        assert ws1.receive_json() == {"type": "pong"}
        assert env["controller"].keys.held_keys == ["shift"]

        # Phone 2 pairs with PIN -> kicks Phone 1 and releases Shift
        with client.websocket_connect("/ws") as ws2:
            ws2.send_json({"type": "auth", "pin": "654321"})
            res2 = ws2.receive_json()
            assert res2["ok"] is True
            assert res2["token"] != token1

            # Held Shift from phone 1 was released immediately
            assert env["controller"].keys.held_keys == []
            assert ("release", "KEY_SHIFT") in env["kb"].events

            # Phone 1 receives kicked notice
            notice = ws1.receive_json()
            assert notice["type"] == "notice"
            assert notice["code"] == "kicked"

            # Old token from phone 1 is now invalid
            assert not env["auth"].verify_token(token1).ok
