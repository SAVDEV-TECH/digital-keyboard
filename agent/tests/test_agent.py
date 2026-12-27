from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

AGENT_DIR = Path(__file__).resolve().parent.parent
if str(AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(AGENT_DIR))

from auth import AuthManager  # noqa: E402
from autostart import (  # noqa: E402
    APP_VALUE_NAME,
    get_launch_command,
    is_autostart_enabled,
    set_autostart_enabled,
)
from files import FileReceiver, sanitize_filename  # noqa: E402
from keys import KeyController, MAX_CLIPBOARD_LENGTH, MAX_TEXT_LENGTH  # noqa: E402
from main import AgentController, create_app  # noqa: E402
from mouse import MouseController  # noqa: E402
from system_ctrl import SystemController  # noqa: E402
from tls import ensure_local_tls_cert  # noqa: E402
from tray import create_tray_icon_image  # noqa: E402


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


MEDIA_KEYS = [
    "volume_up",
    "volume_down",
    "volume_mute",
    "media_play_pause",
    "media_next",
    "media_previous",
]

FAKE_KEY_MAP = {
    name: f"KEY_{name.upper()}"
    for name in [
        "esc", "tab", "enter", "space", "backspace", "delete", "insert",
        "home", "end", "page_up", "page_down", "up", "down", "left", "right",
        "ctrl", "alt", "shift", "win", "print_screen", "caps_lock",
        *MEDIA_KEYS,
        *(f"f{i}" for i in range(1, 13)),
    ]
}

FAKE_BUTTON_MAP = {
    "left": "BTN_LEFT",
    "right": "BTN_RIGHT",
    "middle": "BTN_MIDDLE",
}


def make_test_stack(
    pin: str = "483920",
    storage_path: Path | None = None,
    download_dir: Path | None = None,
    max_upload_bytes: int = 1024 * 1024,
):
    now = [100.0]
    auth = AuthManager(pin=pin, clock=lambda: now[0], storage_path=storage_path)
    kb_backend = FakeKeyboardBackend()
    mouse_backend = FakeMouseBackend()
    clipboard_values: list[str] = []
    clipboard_state = {"value": ""}
    locked_calls: list[bool] = []
    system_events: list[tuple[str, Any]] = []
    brightness_state = {"level": 60}

    def fake_clipboard_set(text: str) -> bool:
        clipboard_values.append(text)
        clipboard_state["value"] = text
        return True

    def fake_clipboard_get() -> str:
        return clipboard_state["value"]

    def fake_lock() -> bool:
        locked_calls.append(True)
        system_events.append(("lock", True))
        return True

    def fake_sleep() -> bool:
        system_events.append(("sleep", True))
        return True

    def fake_shutdown(args: list[str]) -> bool:
        system_events.append(("shutdown", args))
        return True

    def fake_brightness_get() -> int:
        return brightness_state["level"]

    def fake_brightness_set(level: int) -> bool:
        brightness_state["level"] = level
        system_events.append(("brightness_set", level))
        return True

    keys = KeyController(
        backend=kb_backend,
        key_map=FAKE_KEY_MAP,
        clipboard_setter=fake_clipboard_set,
        clipboard_getter=fake_clipboard_get,
        workstation_locker=fake_lock,
    )
    mouse = MouseController(backend=mouse_backend, button_map=FAKE_BUTTON_MAP)
    system = SystemController(
        locker=fake_lock,
        sleeper=fake_sleep,
        shutdown_runner=fake_shutdown,
        brightness_getter=fake_brightness_get,
        brightness_setter=fake_brightness_set,
    )
    files = FileReceiver(download_dir=download_dir, max_bytes=max_upload_bytes)
    controller = AgentController(
        auth=auth,
        keys=keys,
        mouse=mouse,
        system=system,
        files=files,
    )
    app = create_app(controller)
    return {
        "now": now,
        "auth": auth,
        "kb": kb_backend,
        "mouse": mouse_backend,
        "clipboard": clipboard_values,
        "clipboard_state": clipboard_state,
        "locked_calls": locked_calls,
        "system_events": system_events,
        "brightness_state": brightness_state,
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


def test_media_keys_and_clipboard_sync_via_websocket():
    env = make_test_stack(pin="246810")
    client = TestClient(env["app"])

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "246810"})
        assert ws.receive_json()["ok"] is True

        # Send all 6 media keys
        for key in MEDIA_KEYS:
            ws.send_json({"type": "key", "key": key, "action": "tap"})
        ws.send_json({"type": "ping"})
        assert ws.receive_json() == {"type": "pong"}

        for key in MEDIA_KEYS:
            assert ("press", f"KEY_{key.upper()}") in env["kb"].events
            assert ("release", f"KEY_{key.upper()}") in env["kb"].events

        # Phone -> Laptop clipboard
        ws.send_json({"type": "clipboard_set", "value": "Copied from phone ₦999"})
        res = ws.receive_json()
        assert res == {"type": "clipboard_result", "ok": True}
        assert env["clipboard_state"]["value"] == "Copied from phone ₦999"

        # Laptop -> Phone clipboard
        env["clipboard_state"]["value"] = "Copied on laptop!"
        ws.send_json({"type": "clipboard_get"})
        clip_msg = ws.receive_json()
        assert clip_msg == {"type": "clipboard", "value": "Copied on laptop!"}

        # Oversized clipboard payload is rejected safely
        ws.send_json({"type": "clipboard_set", "value": "x" * (MAX_CLIPBOARD_LENGTH + 1)})
        err = ws.receive_json()
        assert err["type"] == "error"


def test_remembered_phones_persist_across_restart_and_forget_all(tmp_path: Path):
    storage = tmp_path / "paired_devices.json"
    env1 = make_test_stack(pin="112233", storage_path=storage)
    client1 = TestClient(env1["app"])

    # Pair Phone A with remember=True
    with client1.websocket_connect("/ws") as ws:
        ws.send_json(
            {
                "type": "auth",
                "pin": "112233",
                "remember": True,
                "device_name": "Pixel 8",
            }
        )
        auth_res = ws.receive_json()
        assert auth_res["ok"] is True
        assert auth_res["remembered"] is True
        assert auth_res["device_name"] == "Pixel 8"
        token_a = auth_res["token"]

    # Raw token MUST NOT appear in paired_devices.json (hashed with SHA-256 only)
    disk_text = storage.read_text(encoding="utf-8")
    assert token_a not in disk_text
    parsed = json.loads(disk_text)
    assert len(parsed["devices"]) == 1
    assert parsed["devices"][0]["name"] == "Pixel 8"

    # Simulate agent restart with a brand-new PIN
    env2 = make_test_stack(pin="998877", storage_path=storage)
    client2 = TestClient(env2["app"])

    # Phone A reconnects using saved token WITHOUT needing the new PIN
    with client2.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "token": token_a})
        reauth = ws.receive_json()
        assert reauth["ok"] is True
        assert reauth["remembered"] is True
        assert reauth["device_name"] == "Pixel 8"

    # Pair Phone B as a second remembered device; Phone A stays remembered too
    with client2.websocket_connect("/ws") as ws:
        ws.send_json(
            {
                "type": "auth",
                "pin": "998877",
                "remember": True,
                "device_name": "iPad",
            }
        )
        res_b = ws.receive_json()
        assert res_b["ok"] is True
        token_b = res_b["token"]

    assert len(env2["auth"].paired_devices) == 2
    assert env2["auth"].verify_token(token_a).ok
    assert env2["auth"].verify_token(token_b).ok

    # Forget all phones revokes both tokens and clears disk storage
    removed = env2["auth"].forget_all_devices()
    assert removed == 2
    assert not env2["auth"].verify_token(token_a).ok
    assert not env2["auth"].verify_token(token_b).ok

    env3 = make_test_stack(pin="555555", storage_path=storage)
    assert env3["auth"].paired_devices == []
    assert not env3["auth"].verify_token(token_a).ok


def test_file_transfer_auth_sanitization_dedup_and_size_limit(tmp_path: Path):
    downloads = tmp_path / "downloads"
    env = make_test_stack(pin="777888", download_dir=downloads, max_upload_bytes=128)
    client = TestClient(env["app"])

    # Filename sanitizer strips traversal and reserved names
    assert sanitize_filename("../../etc/passwd") == "passwd"
    assert sanitize_filename('C:\\Windows\\CON.txt') == "_CON.txt"
    assert sanitize_filename("photo:1?.jpg") == "photo_1_.jpg"

    # Unauthenticated upload & list MUST be rejected with 401
    unauth = client.post("/api/upload", content=b"nope", headers={"X-File-Name": "a.txt"})
    assert unauth.status_code == 401
    assert client.get("/api/uploads").status_code == 401

    # Authenticate to obtain token
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "777888"})
        token = ws.receive_json()["token"]

    headers = {"Authorization": f"Bearer {token}", "X-File-Name": "../vacation.jpg"}
    resp1 = client.post("/api/upload", content=b"fake-jpg-bytes", headers=headers)
    assert resp1.status_code == 200
    assert resp1.json()["file"]["name"] == "vacation.jpg"
    assert (downloads / "vacation.jpg").read_bytes() == b"fake-jpg-bytes"

    # Uploading same name again creates a unique file instead of overwriting
    resp2 = client.post("/api/upload", content=b"second-photo", headers=headers)
    assert resp2.status_code == 200
    assert resp2.json()["file"]["name"] == "vacation (1).jpg"
    assert (downloads / "vacation (1).jpg").read_bytes() == b"second-photo"

    # Oversized upload rejected with 413 and leaves no partial file
    big = client.post(
        "/api/upload",
        content=b"x" * 200,
        headers={"Authorization": f"Bearer {token}", "X-File-Name": "too-big.bin"},
    )
    assert big.status_code == 413
    assert not (downloads / "too-big.bin").exists()

    # Recent uploads endpoint returns history
    listing = client.get("/api/uploads", headers={"Authorization": f"Bearer {token}"})
    assert listing.status_code == 200
    names = [item["name"] for item in listing.json()["files"]]
    assert names == ["vacation (1).jpg", "vacation.jpg"]


def test_system_controls_brightness_and_confirmed_power_actions():
    env = make_test_stack(pin="314159")
    client = TestClient(env["app"])

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "314159"})
        assert ws.receive_json()["ok"] is True

        # Brightness up / down / set
        ws.send_json({"type": "system", "action": "brightness_up"})
        r1 = ws.receive_json()
        assert r1["ok"] is True and r1["brightness"] == 70

        ws.send_json({"type": "system", "action": "brightness_down"})
        r2 = ws.receive_json()
        assert r2["ok"] is True and r2["brightness"] == 60

        ws.send_json({"type": "system", "action": "brightness_set", "value": 95})
        r3 = ws.receive_json()
        assert r3["ok"] is True and r3["brightness"] == 95

        # Sleep/shutdown/restart REQUIRE confirm=True
        ws.send_json({"type": "system", "action": "shutdown"})
        denied = ws.receive_json()
        assert denied["ok"] is False

        ws.send_json({"type": "system", "action": "shutdown", "confirm": True})
        ok_shut = ws.receive_json()
        assert ok_shut["ok"] is True
        assert ("shutdown", ["/s", "/t", "5"]) in env["system_events"]

        ws.send_json({"type": "system", "action": "cancel_shutdown"})
        ok_cancel = ws.receive_json()
        assert ok_cancel["ok"] is True
        assert ("shutdown", ["/a"]) in env["system_events"]

        # Holding Ctrl before sleep releases held keys automatically
        ws.send_json({"type": "key", "key": "ctrl", "action": "down"})
        ws.send_json({"type": "system", "action": "sleep", "confirm": True})
        ok_sleep = ws.receive_json()
        assert ok_sleep["ok"] is True
        assert env["controller"].keys.held_keys == []
        assert ("sleep", True) in env["system_events"]


def test_local_tls_certificate_generation_caching_and_ip_rotation(tmp_path: Path):
    from cryptography import x509

    cert_dir = tmp_path / "certs"
    first = ensure_local_tls_cert("192.168.1.42", cert_dir=cert_dir, hostname="test-laptop")
    assert first.cert_path.is_file()
    assert first.key_path.is_file()
    assert len(first.fingerprint.split(":")) == 8

    parsed = x509.load_pem_x509_certificate(first.cert_path.read_bytes())
    san = parsed.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    ip_strings = {str(ip) for ip in san.get_values_for_type(x509.IPAddress)}
    assert "192.168.1.42" in ip_strings
    assert "127.0.0.1" in ip_strings

    # Same IP reuses the cached certificate
    second = ensure_local_tls_cert("192.168.1.42", cert_dir=cert_dir, hostname="test-laptop")
    assert second.fingerprint == first.fingerprint

    # Changing LAN IP regenerates the certificate with the new SAN
    third = ensure_local_tls_cert("10.0.0.55", cert_dir=cert_dir, hostname="test-laptop")
    assert third.fingerprint != first.fingerprint
    parsed_new = x509.load_pem_x509_certificate(third.cert_path.read_bytes())
    san_new = parsed_new.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    assert "10.0.0.55" in {str(ip) for ip in san_new.get_values_for_type(x509.IPAddress)}


def test_websocket_rejects_unauthenticated_and_handles_full_protocol():
    env = make_test_stack(pin="483920")
    client = TestClient(env["app"])

    # Health endpoint works
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["version"] == "3.0.0"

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

            # Old ephemeral token from phone 1 is now invalid
            assert not env["auth"].verify_token(token1).ok


def test_autostart_registry_helper_and_tray_icon():
    class FakeKey:
        def __init__(self, store: dict[str, str]) -> None:
            self._store = store

        def __enter__(self) -> FakeKey:
            return self

        def __exit__(self, *args: object) -> None:
            return None

    class FakeWinreg:
        HKEY_CURRENT_USER = 1
        KEY_READ = 2
        KEY_SET_VALUE = 4
        REG_SZ = 1

        def __init__(self) -> None:
            self.values: dict[str, str] = {}

        def OpenKey(self, root: int, subkey: str, reserved: int, access: int) -> FakeKey:
            return FakeKey(self.values)

        def QueryValueEx(self, key: FakeKey, name: str) -> tuple[str, int]:
            if name not in self.values:
                raise FileNotFoundError(name)
            return self.values[name], self.REG_SZ

        def SetValueEx(self, key: FakeKey, name: str, reserved: int, typ: int, val: str) -> None:
            self.values[name] = val

        def DeleteValue(self, key: FakeKey, name: str) -> None:
            if name not in self.values:
                raise FileNotFoundError(name)
            del self.values[name]

    fake_reg = FakeWinreg()
    assert not is_autostart_enabled(reg_module=fake_reg)
    assert set_autostart_enabled(True, reg_module=fake_reg) is True
    assert is_autostart_enabled(reg_module=fake_reg) is True
    assert "--minimized" in fake_reg.values[APP_VALUE_NAME]
    assert "--minimized" in get_launch_command(minimized=True)

    assert set_autostart_enabled(False, reg_module=fake_reg) is True
    assert is_autostart_enabled(reg_module=fake_reg) is False

    # Verify tray icons render cleanly for both waiting and connected states
    img_wait = create_tray_icon_image(connected=False)
    img_conn = create_tray_icon_image(connected=True)
    assert img_wait.size == (64, 64)
    assert img_conn.size == (64, 64)
    assert img_wait.tobytes() != img_conn.tobytes()
