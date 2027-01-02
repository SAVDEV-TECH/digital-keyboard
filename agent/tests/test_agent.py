from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from PIL import Image

AGENT_DIR = Path(__file__).resolve().parent.parent
if str(AGENT_DIR) not in sys.path:
    sys.path.insert(0, str(AGENT_DIR))

from audio import AudioController  # noqa: E402
from auth import AuthManager  # noqa: E402
from autostart import (  # noqa: E402
    APP_VALUE_NAME,
    get_launch_command,
    is_autostart_enabled,
    set_autostart_enabled,
)
from files import FileReceiver, sanitize_filename  # noqa: E402
from keys import KeyController, MAX_CLIPBOARD_LENGTH, MAX_TEXT_LENGTH  # noqa: E402
from launcher import AppLauncher, validate_http_url  # noqa: E402
from main import AGENT_VERSION, AgentController, create_app  # noqa: E402
from monitor import SystemMonitor  # noqa: E402
from mouse import MouseController  # noqa: E402
from screen import MonitorInfo, ScreenCapturer  # noqa: E402
from system_ctrl import SystemController  # noqa: E402
from tls import ensure_local_tls_cert  # noqa: E402
from tray import create_tray_icon_image  # noqa: E402
from updates import UpdateChecker, parse_semver  # noqa: E402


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
        self._position: tuple[int, int] = (0, 0)

    @property
    def position(self) -> tuple[int, int]:
        return self._position

    @position.setter
    def position(self, coords: tuple[int, int]) -> None:
        self._position = coords
        self.events.append(("position", coords))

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
        "equal", "minus",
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
    browse_roots: dict[str, tuple[str, Path]] | None = None,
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
    launch_events: list[tuple[str, str]] = []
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

    def fake_open_url(url: str) -> bool:
        launch_events.append(("url", url))
        return True

    def fake_launch_app(app_id: str) -> tuple[bool, str]:
        launch_events.append(("app", app_id))
        return True, f"Opened {app_id}."

    def fake_grab() -> Image.Image:
        return Image.new("RGB", (1920, 1080), color=(20, 40, 80))

    def fake_status() -> dict[str, Any]:
        return {
            "battery_percent": 82,
            "charging": True,
            "ram_percent": 54,
            "ram_used_gb": 8.6,
            "ram_total_gb": 16.0,
            "cpu_percent": 23,
            "active_window": "Visual Studio Code",
        }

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
    files = FileReceiver(
        download_dir=download_dir,
        browse_roots=browse_roots,
        max_bytes=max_upload_bytes,
    )
    audio_state = {"volume": 45, "muted": False}

    def fake_audio_get() -> tuple[int, bool]:
        return audio_state["volume"], audio_state["muted"]

    def fake_audio_set(vol: int) -> bool:
        audio_state["volume"] = vol
        return True

    def fake_audio_mute(muted: bool) -> bool:
        audio_state["muted"] = muted
        return True

    screen = ScreenCapturer(
        grabber=fake_grab,
        size_getter=lambda: (1920, 1080),
        monitor_lister=lambda: [],
    )
    launcher = AppLauncher(url_opener=fake_open_url, app_runner=fake_launch_app)
    monitor = SystemMonitor(provider=fake_status)
    audio = AudioController(
        state_getter=fake_audio_get,
        volume_setter=fake_audio_set,
        mute_setter=fake_audio_mute,
    )
    updates = UpdateChecker(
        current_version=AGENT_VERSION,
        fetcher=lambda: {
            "tag_name": "v9.9.9",
            "html_url": "https://github.com/SAVDEV-TECH/digital-keyboard/releases/tag/v9.9.9",
            "assets": [
                {
                    "name": "DigitalKeyboard.exe",
                    "browser_download_url": "https://github.com/SAVDEV-TECH/digital-keyboard/releases/download/v9.9.9/DigitalKeyboard.exe",
                }
            ],
        },
    )
    controller = AgentController(
        auth=auth,
        keys=keys,
        mouse=mouse,
        system=system,
        files=files,
        screen=screen,
        launcher=launcher,
        monitor=monitor,
        audio=audio,
        updates=updates,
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
        "launch_events": launch_events,
        "brightness_state": brightness_state,
        "audio_state": audio_state,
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

        # Send all 6 media keys + browser zoom shortcuts
        for key in MEDIA_KEYS:
            ws.send_json({"type": "key", "key": key, "action": "tap"})
        ws.send_json({"type": "shortcut", "keys": ["ctrl", "equal"]})
        ws.send_json({"type": "shortcut", "keys": ["ctrl", "minus"]})
        ws.send_json({"type": "ping"})
        assert ws.receive_json() == {"type": "pong"}

        for key in MEDIA_KEYS:
            assert ("press", f"KEY_{key.upper()}") in env["kb"].events
            assert ("release", f"KEY_{key.upper()}") in env["kb"].events
        assert ("press", "KEY_EQUAL") in env["kb"].events
        assert ("press", "KEY_MINUS") in env["kb"].events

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


def test_remembered_phones_per_device_rename_and_revoke(tmp_path: Path):
    storage = tmp_path / "paired_devices.json"
    env1 = make_test_stack(pin="112233", storage_path=storage)
    client1 = TestClient(env1["app"])

    # Pair Phone A and Phone B with remember=True
    with client1.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "112233", "remember": True, "device_name": "Pixel 8"})
        res_a = ws.receive_json()
        assert res_a["ok"] is True
        token_a = res_a["token"]

    with client1.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "112233", "remember": True, "device_name": "iPad"})
        res_b = ws.receive_json()
        assert res_b["ok"] is True
        token_b = res_b["token"]

    # Raw tokens MUST NOT appear on disk
    disk_text = storage.read_text(encoding="utf-8")
    assert token_a not in disk_text and token_b not in disk_text

    # Unauthenticated device API rejected
    assert client1.get("/api/devices").status_code == 401

    headers_a = {"Authorization": f"Bearer {token_a}"}
    dev_list = client1.get("/api/devices", headers=headers_a)
    assert dev_list.status_code == 200
    devices = dev_list.json()["devices"]
    assert len(devices) == 2
    dev_a = next(d for d in devices if d["is_current"])
    dev_b = next(d for d in devices if not d["is_current"])
    assert dev_a["name"] == "Pixel 8"
    assert dev_b["name"] == "iPad"

    # Rename Phone B
    ren = client1.post(
        f"/api/devices/{dev_b['id']}/rename",
        headers=headers_a,
        json={"name": "Work iPad"},
    )
    assert ren.status_code == 200
    assert ren.json()["device"]["name"] == "Work iPad"

    # Revoke ONLY Phone B -> Phone A still works across restart, Phone B does not
    rev = client1.delete(f"/api/devices/{dev_b['id']}", headers=headers_a)
    assert rev.status_code == 200

    env2 = make_test_stack(pin="998877", storage_path=storage)
    assert env2["auth"].verify_token(token_a).ok
    assert not env2["auth"].verify_token(token_b).ok

    # Forget all revokes remaining
    assert env2["auth"].forget_all_devices() == 1
    assert not env2["auth"].verify_token(token_a).ok


def test_two_way_file_transfer_browse_download_and_sandbox(tmp_path: Path):
    downloads = tmp_path / "downloads"
    docs = tmp_path / "docs"
    outside = tmp_path / "secret.txt"
    downloads.mkdir()
    (docs / "notes").mkdir(parents=True)
    (docs / "notes" / "todo.txt").write_text("Buy milk", encoding="utf-8")
    outside.write_text("TOP SECRET", encoding="utf-8")

    # Symlink attempting to escape the allowed root
    (docs / "escape_link.txt").symlink_to(outside)

    browse_roots = {
        "digital_keyboard": ("Received", downloads),
        "documents": ("Documents", docs),
    }
    env = make_test_stack(
        pin="777888",
        download_dir=downloads,
        browse_roots=browse_roots,
        max_upload_bytes=128,
    )
    client = TestClient(env["app"])

    # Filename sanitizer strips traversal and reserved names
    assert sanitize_filename("../../etc/passwd") == "passwd"
    assert sanitize_filename('C:\\Windows\\CON.txt') == "_CON.txt"
    assert sanitize_filename("photo:1?.jpg") == "photo_1_.jpg"

    # Unauthenticated endpoints rejected with 401
    assert client.post("/api/upload", content=b"nope", headers={"X-File-Name": "a.txt"}).status_code == 401
    assert client.get("/api/files/browse?root=documents").status_code == 401
    assert client.get("/api/files/download?root=documents&path=notes/todo.txt").status_code == 401

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "777888"})
        token = ws.receive_json()["token"]
    auth_headers = {"Authorization": f"Bearer {token}"}

    # Upload + deduplication + 413 cap
    resp1 = client.post("/api/upload", content=b"fake-jpg-bytes", headers={**auth_headers, "X-File-Name": "../vacation.jpg"})
    assert resp1.status_code == 200 and resp1.json()["file"]["name"] == "vacation.jpg"
    resp2 = client.post("/api/upload", content=b"second-photo", headers={**auth_headers, "X-File-Name": "vacation.jpg"})
    assert resp2.status_code == 200 and resp2.json()["file"]["name"] == "vacation (1).jpg"
    big = client.post("/api/upload", content=b"x" * 200, headers={**auth_headers, "X-File-Name": "too-big.bin"})
    assert big.status_code == 413

    # Browse root documents (symlink pointing outside MUST be excluded!)
    b_root = client.get("/api/files/browse?root=documents", headers=auth_headers)
    assert b_root.status_code == 200
    entry_names = [e["name"] for e in b_root.json()["entries"]]
    assert "notes" in entry_names
    assert "escape_link.txt" not in entry_names

    # Browse subfolder & download file
    b_sub = client.get("/api/files/browse?root=documents&path=notes", headers=auth_headers)
    assert b_sub.status_code == 200
    assert b_sub.json()["parent"] == ""
    assert [e["name"] for e in b_sub.json()["entries"]] == ["todo.txt"]

    dl = client.get("/api/files/download?root=documents&path=notes/todo.txt", headers=auth_headers)
    assert dl.status_code == 200
    assert dl.content == b"Buy milk"

    # Path traversal and symlink escape MUST be rejected with 403!
    assert client.get("/api/files/browse?root=documents&path=../", headers=auth_headers).status_code == 403
    assert client.get("/api/files/download?root=documents&path=../secret.txt", headers=auth_headers).status_code == 403
    assert client.get("/api/files/download?root=documents&path=escape_link.txt", headers=auth_headers).status_code == 403
    assert client.get("/api/files/browse?root=windows_system32", headers=auth_headers).status_code == 400


def test_screen_capture_and_absolute_tap_to_click():
    env = make_test_stack(pin="135790")
    client = TestClient(env["app"])

    # Unauthenticated screen capture rejected
    assert client.get("/api/screen").status_code == 401

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "135790"})
        token = ws.receive_json()["token"]

        # Capture scaled JPEG frame
        shot = client.get("/api/screen?max_width=640&quality=60", headers={"Authorization": f"Bearer {token}"})
        assert shot.status_code == 200
        assert shot.headers["content-type"] == "image/jpeg"
        assert shot.headers["x-screen-width"] == "1920"
        assert shot.headers["x-screen-height"] == "1080"
        assert shot.content[:2] == b"\xff\xd8"  # Valid JPEG SOI marker

        # Tap-to-click at center (0.5, 0.5) & right-click
        ws.send_json({"type": "mouse_abs", "x_norm": 0.5, "y_norm": 0.5, "action": "double_click"})
        ws.send_json({"type": "mouse_abs", "x_norm": 1.0, "y_norm": 0.0, "action": "right_click"})
        ws.send_json({"type": "ping"})
        assert ws.receive_json() == {"type": "pong"}

        assert ("position", (960, 540)) in env["mouse"].events
        assert ("click", ("BTN_LEFT", 2)) in env["mouse"].events
        assert ("position", (1919, 0)) in env["mouse"].events
        assert ("click", ("BTN_RIGHT", 1)) in env["mouse"].events


def test_launcher_monitor_and_privacy_boss_key():
    # URL validation allows http(s) and rejects dangerous schemes
    assert validate_http_url("youtube.com") == "https://youtube.com"
    with pytest.raises(ValueError):
        validate_http_url("file:///C:/Windows/System32/cmd.exe")
    with pytest.raises(ValueError):
        validate_http_url("javascript:alert(1)")

    env = make_test_stack(pin="246824")
    client = TestClient(env["app"])

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "246824"})
        assert ws.receive_json()["ok"] is True

        # Open URL
        ws.send_json({"type": "open_url", "url": "github.com"})
        r_url = ws.receive_json()
        assert r_url["type"] == "launch_result" and r_url["ok"] is True
        assert ("url", "https://github.com") in env["launch_events"]

        # Reject file:// URL
        ws.send_json({"type": "open_url", "url": "file:///etc/passwd"})
        assert ws.receive_json()["type"] == "error"

        # Launch allowlisted app & reject disallowed app
        ws.send_json({"type": "launch_app", "app": "calculator"})
        r_app = ws.receive_json()
        assert r_app["type"] == "launch_result" and r_app["ok"] is True
        assert ("app", "calculator") in env["launch_events"]

        ws.send_json({"type": "launch_app", "app": "powershell_evil"})
        assert ws.receive_json()["type"] == "error"

        # Live laptop status monitor
        ws.send_json({"type": "status_get"})
        st = ws.receive_json()
        assert st["type"] == "laptop_status"
        assert st["battery_percent"] == 82
        assert st["charging"] is True
        assert st["ram_percent"] == 54
        assert st["cpu_percent"] == 23
        assert st["active_window"] == "Visual Studio Code"

        # Privacy Boss Key (hide_mute) releases held keys, mutes audio, and sends Win+D
        ws.send_json({"type": "key", "key": "shift", "action": "down"})
        ws.send_json({"type": "privacy_shield", "mode": "hide_mute"})
        sh = ws.receive_json()
        assert sh["type"] == "system_result" and sh["action"] == "privacy_shield" and sh["ok"] is True
        assert env["controller"].keys.held_keys == []
        assert ("press", "KEY_VOLUME_MUTE") in env["kb"].events
        assert ("press", "KEY_WIN") in env["kb"].events
        assert ("press", "d") in env["kb"].events


def test_system_controls_brightness_and_confirmed_power_actions():
    env = make_test_stack(pin="314159")
    client = TestClient(env["app"])

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "314159"})
        assert ws.receive_json()["ok"] is True

        ws.send_json({"type": "system", "action": "brightness_up"})
        r1 = ws.receive_json()
        assert r1["ok"] is True and r1["brightness"] == 70

        ws.send_json({"type": "system", "action": "brightness_down"})
        r2 = ws.receive_json()
        assert r2["ok"] is True and r2["brightness"] == 60

        ws.send_json({"type": "system", "action": "brightness_set", "value": 95})
        r3 = ws.receive_json()
        assert r3["ok"] is True and r3["brightness"] == 95

        ws.send_json({"type": "system", "action": "shutdown"})
        assert ws.receive_json()["ok"] is False

        ws.send_json({"type": "system", "action": "shutdown", "confirm": True})
        assert ws.receive_json()["ok"] is True
        assert ("shutdown", ["/s", "/t", "5"]) in env["system_events"]

        ws.send_json({"type": "system", "action": "cancel_shutdown"})
        assert ws.receive_json()["ok"] is True
        assert ("shutdown", ["/a"]) in env["system_events"]

        ws.send_json({"type": "key", "key": "ctrl", "action": "down"})
        ws.send_json({"type": "system", "action": "sleep", "confirm": True})
        assert ws.receive_json()["ok"] is True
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

    second = ensure_local_tls_cert("192.168.1.42", cert_dir=cert_dir, hostname="test-laptop")
    assert second.fingerprint == first.fingerprint

    third = ensure_local_tls_cert("10.0.0.55", cert_dir=cert_dir, hostname="test-laptop")
    assert third.fingerprint != first.fingerprint
    parsed_new = x509.load_pem_x509_certificate(third.cert_path.read_bytes())
    san_new = parsed_new.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    assert "10.0.0.55" in {str(ip) for ip in san_new.get_values_for_type(x509.IPAddress)}


def test_websocket_rejects_unauthenticated_and_handles_full_protocol():
    env = make_test_stack(pin="483920")
    client = TestClient(env["app"])

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["version"] == AGENT_VERSION

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "text", "value": "pwned"})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert env["kb"].events == []

        ws.send_json({"type": "auth", "pin": "111111"})
        fail = ws.receive_json()
        assert fail["type"] == "auth_result" and fail["ok"] is False and fail["attempts_left"] == 4

        ws.send_json({"type": "auth", "pin": "483920"})
        ok = ws.receive_json()
        assert ok["type"] == "auth_result" and ok["ok"] is True
        token = ok["token"]
        assert isinstance(token, str) and len(token) > 10

        ws.send_json({"type": "text", "value": "hello"})
        ws.send_json({"type": "backspace", "count": 2})
        ws.send_json({"type": "shortcut", "keys": ["ctrl", "c"]})
        ws.send_json({"type": "key", "key": "ctrl", "action": "down"})
        ws.send_json({"type": "mouse_move", "dx": 15, "dy": -8})
        ws.send_json({"type": "mouse_click", "button": "left", "action": "down"})
        ws.send_json({"type": "scroll", "dy": -3})
        ws.send_json({"type": "ping"})

        pong = ws.receive_json()
        assert pong == {"type": "pong"}

        assert env["controller"].keys.held_keys == ["ctrl"]
        assert env["controller"].mouse.held_buttons == ["left"]

    assert env["controller"].keys.held_keys == []
    assert env["controller"].mouse.held_buttons == []
    assert ("release", "KEY_CTRL") in env["kb"].events
    assert ("release", "BTN_LEFT") in env["mouse"].events

    with client.websocket_connect("/ws") as ws2:
        ws2.send_json({"type": "auth", "token": token})
        reauth = ws2.receive_json()
        assert reauth["ok"] is True and reauth["token"] == token


def test_second_phone_kicks_first_and_releases_held_keys():
    env = make_test_stack(pin="654321")
    client = TestClient(env["app"])

    with client.websocket_connect("/ws") as ws1:
        ws1.send_json({"type": "auth", "pin": "654321"})
        res1 = ws1.receive_json()
        assert res1["ok"] is True
        token1 = res1["token"]

        ws1.send_json({"type": "key", "key": "shift", "action": "down"})
        ws1.send_json({"type": "ping"})
        assert ws1.receive_json() == {"type": "pong"}
        assert env["controller"].keys.held_keys == ["shift"]

        with client.websocket_connect("/ws") as ws2:
            ws2.send_json({"type": "auth", "pin": "654321"})
            res2 = ws2.receive_json()
            assert res2["ok"] is True and res2["token"] != token1

            assert env["controller"].keys.held_keys == []
            assert ("release", "KEY_SHIFT") in env["kb"].events

            notice = ws1.receive_json()
            assert notice["type"] == "notice" and notice["code"] == "kicked"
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

    img_wait = create_tray_icon_image(connected=False)
    img_conn = create_tray_icon_image(connected=True)
    assert img_wait.size == (64, 64)
    assert img_conn.size == (64, 64)
    assert img_wait.tobytes() != img_conn.tobytes()


def test_v5_multi_monitor_capture_and_coordinate_mapping():
    monitors = [
        MonitorInfo(id="0", label="Monitor 1 (Primary)", left=0, top=0, width=1920, height=1080, is_primary=True),
        MonitorInfo(id="1", label="Monitor 2", left=-1280, top=0, width=1280, height=720, is_primary=False),
    ]

    def grab_for_mon(mon: MonitorInfo) -> Image.Image:
        return Image.new("RGB", (mon.width, mon.height), color=(10, 20, 30))

    env = make_test_stack(pin="505050")
    env["controller"].screen = ScreenCapturer(
        grabber=grab_for_mon,
        monitor_lister=lambda: monitors,
    )
    client = TestClient(env["app"])

    # Unauthenticated monitor list rejected
    assert client.get("/api/screen/monitors").status_code == 401

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "505050"})
        token = ws.receive_json()["token"]
        headers = {"Authorization": f"Bearer {token}"}

        # Lists 2 physical monitors + virtual "all" display
        m_resp = client.get("/api/screen/monitors", headers=headers)
        assert m_resp.status_code == 200
        ids = [m["id"] for m in m_resp.json()["monitors"]]
        assert ids == ["0", "1", "all"]

        # Capture Monitor 2 (left=-1280, width=1280, height=720)
        shot = client.get("/api/screen?monitor=1&max_width=640", headers=headers)
        assert shot.status_code == 200
        assert shot.headers["x-monitor-id"] == "1"
        assert shot.headers["x-screen-width"] == "1280"

        # Tap center of Monitor 2 maps to negative X (-640, 360)!
        ws.send_json({"type": "mouse_abs", "x_norm": 0.5, "y_norm": 0.5, "action": "click", "monitor": "1"})
        ws.send_json({"type": "ping"})
        assert ws.receive_json() == {"type": "pong"}
        assert ("position", (-640, 360)) in env["mouse"].events


def test_v5_exact_audio_slider_and_update_checker():
    assert parse_semver("v5.0.0") > parse_semver("v4.9.9")
    assert parse_semver("v5.1.0") > parse_semver("v5.0.0")

    env = make_test_stack(pin="515151")
    client = TestClient(env["app"])

    assert client.get("/api/update-check").status_code == 401

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "515151"})
        token = ws.receive_json()["token"]

        # Audio get / set / mute
        ws.send_json({"type": "audio_get"})
        st = ws.receive_json()
        assert st["type"] == "audio_status" and st["ok"] is True and st["volume"] == 45 and st["muted"] is False

        ws.send_json({"type": "audio_set", "volume": 80})
        st2 = ws.receive_json()
        assert st2["ok"] is True and st2["volume"] == 80
        assert env["audio_state"]["volume"] == 80

        ws.send_json({"type": "audio_mute", "muted": True})
        st3 = ws.receive_json()
        assert st3["ok"] is True and st3["muted"] is True

        # Update checker detects mock v9.9.9 release
        upd = client.get("/api/update-check", headers={"Authorization": f"Bearer {token}"})
        assert upd.status_code == 200
        body = upd.json()
        assert body["ok"] is True
        assert body["update_available"] is True
        assert body["latest_version"] == "9.9.9"
        assert body["download_url"].endswith("DigitalKeyboard.exe")


def test_v6_power_scheduler_and_find_notify_laptop():
    from notify import Notifier

    chime_calls: list[bool] = []
    toast_calls: list[tuple[str, str]] = []
    env = make_test_stack(pin="606060")
    env["controller"].notifier = Notifier(
        chime_fn=lambda: (chime_calls.append(True) or True),
        toast_fn=lambda title, msg: (toast_calls.append((title, msg)) or True),
    )
    client = TestClient(env["app"])

    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "606060"})
        assert ws.receive_json()["ok"] is True

        # Schedule a 15-minute sleep timer
        ws.send_json({"type": "timer_set", "action": "sleep", "minutes": 15})
        t_set = ws.receive_json()
        assert t_set["type"] == "timer_status"
        assert t_set["active"] is True
        assert t_set["action"] == "sleep"
        assert t_set["remaining_seconds"] == 900

        # Query timer status
        ws.send_json({"type": "timer_get"})
        t_get = ws.receive_json()
        assert t_get["active"] is True and t_get["remaining_seconds"] > 890

        # Reject invalid timer action or out-of-range duration
        ws.send_json({"type": "timer_set", "action": "format_c", "minutes": 10})
        assert ws.receive_json()["type"] == "error"

        # Cancel active timer
        ws.send_json({"type": "timer_cancel"})
        t_cancel = ws.receive_json()
        assert t_cancel["active"] is False and t_cancel["remaining_seconds"] == 0

        # Find My Laptop rings chime + sends toast
        ws.send_json({"type": "find_laptop"})
        f_res = ws.receive_json()
        assert f_res["type"] == "system_result" and f_res["action"] == "find_laptop" and f_res["ok"] is True
        assert chime_calls == [True]
        assert any(title == "Find My Laptop" for title, _ in toast_calls)

        # Custom popup notification to laptop
        ws.send_json({"type": "notify_laptop", "title": "Reminder", "message": "Dinner is ready!"})
        n_res = ws.receive_json()
        assert n_res["type"] == "system_result" and n_res["action"] == "notify_laptop" and n_res["ok"] is True
        assert ("Reminder", "Dinner is ready!") in toast_calls


def test_v6_1_zero_disk_movie_cast_relay_and_player_control():
    import asyncio
    import socket
    import threading
    import time

    import httpx
    import uvicorn
    import websockets
    from cast import CastManager, parse_byte_range

    # Range parser clamps large open-ended requests to max_chunk
    assert parse_byte_range("bytes=0-", 5_000_000, max_chunk=1024) == (0, 1023)
    assert parse_byte_range("bytes=500-799", 5_000_000, max_chunk=1024) == (500, 799)
    assert parse_byte_range("bytes=-200", 1000, max_chunk=1024) == (800, 999)
    assert parse_byte_range("bytes=9999-10000", 1000, max_chunk=1024) is None

    opened_urls: list[str] = []
    env = make_test_stack(pin="616161")
    env["controller"].cast = CastManager(
        browser_opener=lambda url: (opened_urls.append(url) or True),
        chunk_timeout=5.0,
    )

    # Bind an ephemeral localhost port for a real single-loop uvicorn server
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]

    env["controller"].cast.set_http_port(port)
    config = uvicorn.Config(env["app"], host="127.0.0.1", port=port, log_level="error")
    server = uvicorn.Server(config)
    srv_thread = threading.Thread(target=server.run, daemon=True)
    srv_thread.start()

    base_http = f"http://127.0.0.1:{port}"
    base_ws = f"ws://127.0.0.1:{port}"

    deadline = time.monotonic() + 5.0
    while not server.started and time.monotonic() < deadline:
        time.sleep(0.02)
    assert server.started

    fake_movie = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"

    async def _run_cast_flow() -> None:
        async with httpx.AsyncClient(base_url=base_http, timeout=5.0) as http:
            # Unauthenticated start rejected
            unauth = await http.post("/api/cast/start", json={"filename": "a.mp4", "size": 100})
            assert unauth.status_code == 401

            async with websockets.connect(f"{base_ws}/ws") as phone_ws:
                await phone_ws.send(json.dumps({"type": "auth", "pin": "616161"}))
                auth_msg = json.loads(await phone_ws.recv())
                assert auth_msg["ok"] is True
                assert auth_msg.get("agent_version") == "6.6.0"
                token = auth_msg["token"]
                headers = {"Authorization": f"Bearer {token}"}

                # Root HTML includes no-store cache header so phones always pick up updates
                root_resp = await http.get("/")
                assert root_resp.status_code == 200
                assert "no-store" in root_resp.headers.get("cache-control", "")

                # Start zero-disk cast session
                start_resp = await http.post(
                    "/api/cast/start",
                    headers=headers,
                    json={
                        "filename": "Inception.mp4",
                        "size": len(fake_movie),
                        "mime_type": "video/mp4",
                        "open_player": True,
                    },
                )
                assert start_resp.status_code == 200
                sid = start_resp.json()["session_id"]
                assert len(opened_urls) == 1 and f"/cast?session={sid}" in opened_urls[0]

                status_push = json.loads(await phone_ws.recv())
                assert status_push["type"] == "cast_status" and status_push["active"] is True

                # Laptop Cinema Player HTML & HEAD metadata
                player_page = await http.get(f"/cast?session={sid}")
                assert player_page.status_code == 200
                assert "Inception.mp4" in player_page.text
                assert f"/api/cast/{sid}/stream" in player_page.text

                head_resp = await http.head(f"/api/cast/{sid}/stream")
                assert head_resp.status_code == 200
                assert head_resp.headers["accept-ranges"] == "bytes"
                assert head_resp.headers["content-length"] == str(len(fake_movie))

                # Concurrent HTTP 206 byte-range stream + phone WS chunk fulfillment
                stream_task = asyncio.create_task(
                    http.get(f"/api/cast/{sid}/stream", headers={"Range": "bytes=10-19"})
                )
                chunk_req = json.loads(await phone_ws.recv())
                assert chunk_req["type"] == "cast_chunk_request"
                assert chunk_req["start"] == 10 and chunk_req["end"] == 19

                up = await http.post(
                    f"/api/cast/{sid}/chunk/{chunk_req['req_id']}",
                    headers={**headers, "Content-Type": "application/octet-stream"},
                    content=fake_movie[10:20],
                )
                assert up.status_code == 200

                stream_resp = await stream_task
                assert stream_resp.status_code == 206
                assert stream_resp.content == b"ABCDEFGHIJ"
                assert stream_resp.headers["content-range"] == f"bytes 10-19/{len(fake_movie)}"

                # Laptop Cinema Player WS sync & remote control
                async with websockets.connect(f"{base_ws}/ws/cast-player/{sid}") as player_ws:
                    connected_push = json.loads(await phone_ws.recv())
                    assert connected_push["player_connected"] is True

                    await player_ws.send(
                        json.dumps(
                            {
                                "type": "player_state",
                                "playing": True,
                                "current_time": 42.5,
                                "duration": 180.0,
                                "volume": 0.8,
                                "muted": False,
                            }
                        )
                    )
                    state_push = json.loads(await phone_ws.recv())
                    assert state_push["playing"] is True and state_push["current_time"] == 42.5

                    await phone_ws.send(
                        json.dumps({"type": "cast_control", "action": "seek_by", "value": 10})
                    )
                    player_cmd = json.loads(await player_ws.recv())
                    assert player_cmd == {"type": "cast_control", "action": "seek_by", "value": 10.0}

                    await phone_ws.send(json.dumps({"type": "cast_stop"}))
                    assert json.loads(await player_ws.recv()) == {"type": "cast_stop"}
                    stopped_push = json.loads(await phone_ws.recv())
                    assert stopped_push == {"type": "cast_status", "active": False}

    try:
        asyncio.run(_run_cast_flow())
    finally:
        server.should_exit = True
        srv_thread.join(timeout=3.0)


def test_v6_5_windows_auto_updater_and_api_apply(tmp_path: Path):
    from updates import (
        UpdateChecker,
        build_windows_updater_script,
        is_trusted_release_url,
    )

    # Trusted URL validation
    assert is_trusted_release_url(
        "https://github.com/SAVDEV-TECH/digital-keyboard/releases/download/v6.5.0/DigitalKeyboard.exe"
    )
    assert is_trusted_release_url(
        "https://objects.githubusercontent.com/github-production-release-asset/999"
    )
    assert not is_trusted_release_url(
        "http://github.com/SAVDEV-TECH/digital-keyboard/releases/download/v6.5.0/DigitalKeyboard.exe"
    )
    assert not is_trusted_release_url(
        "https://github.com/someone-else/other/releases/download/v1.0/app.exe"
    )
    assert not is_trusted_release_url("https://evil.example.com/DigitalKeyboard.exe")

    # Updater script generation
    fake_exe = tmp_path / "DigitalKeyboard.exe"
    fake_exe.write_bytes(b"MZ" + b"\x00" * 100)
    staged_exe = tmp_path / "DigitalKeyboard.exe.update.tmp"
    script_text = build_windows_updater_script(
        pid=12345,
        current_exe=fake_exe,
        staged_exe=staged_exe,
    )
    assert "set PID=12345" in script_text
    assert 'move /Y "%STAGED%" "%TARGET%"' in script_text
    assert 'start "" "%TARGET%"' in script_text
    assert 'del "%~f0"' in script_text

    # Reject untrusted URL
    launched_scripts: list[Path] = []
    progress_ticks: list[int] = []

    def fake_bad_download(_url: str, dest: Path, cb):
        dest.write_bytes(b"NOT_A_PE_FILE" * 100)
        if cb:
            cb(100)
        return dest.stat().st_size

    checker_bad = UpdateChecker(
        current_version="6.4.0",
        downloader=fake_bad_download,
        script_launcher=lambda p: launched_scripts.append(p),
        min_exe_bytes=64,
    )
    ok_untrusted, msg_untrusted = checker_bad.apply_windows_update(
        "https://evil.example.com/bad.exe",
        current_exe=fake_exe,
        force_frozen_check=False,
    )
    assert not ok_untrusted and "untrusted" in msg_untrusted.lower()

    # Reject non-PE header and clean up staged file
    ok_bad_pe, msg_bad_pe = checker_bad.apply_windows_update(
        "https://github.com/SAVDEV-TECH/digital-keyboard/releases/download/v6.5.0/DigitalKeyboard.exe",
        current_exe=fake_exe,
        force_frozen_check=False,
    )
    assert not ok_bad_pe and "valid windows executable" in msg_bad_pe.lower()
    assert not staged_exe.exists()
    assert launched_scripts == []

    # Succeed with valid MZ executable payload
    def fake_good_download(_url: str, dest: Path, cb):
        payload = b"MZ" + b"\x90" * 1024
        dest.write_bytes(payload)
        if cb:
            cb(50)
            cb(100)
        return len(payload)

    checker_good = UpdateChecker(
        current_version="6.4.0",
        downloader=fake_good_download,
        script_launcher=lambda p: launched_scripts.append(p),
        min_exe_bytes=64,
    )
    ok_good, _ = checker_good.apply_windows_update(
        "https://github.com/SAVDEV-TECH/digital-keyboard/releases/download/v6.5.0/DigitalKeyboard.exe",
        current_exe=fake_exe,
        on_progress=lambda pct: progress_ticks.append(pct),
        force_frozen_check=False,
    )
    assert ok_good is True
    assert progress_ticks == [50, 100]
    assert len(launched_scripts) == 1
    assert launched_scripts[0].exists()
    launched_scripts[0].unlink(missing_ok=True)

    # HTTP /api/update-apply enforces Bearer auth and returns 400 when not frozen Windows .exe
    env = make_test_stack(pin="656565")
    client = TestClient(env["app"])
    assert client.post("/api/update-apply").status_code == 401
    with client.websocket_connect("/ws") as ws:
        ws.send_json({"type": "auth", "pin": "656565"})
        token = ws.receive_json()["token"]
    apply_resp = client.post(
        "/api/update-apply",
        headers={"Authorization": f"Bearer {token}"},
        json={},
    )
    assert apply_resp.status_code == 400
    assert "packaged windows" in apply_resp.json()["message"].lower()


def test_v6_6_multi_adapter_usb_and_wifi_detection():
    from main import classify_adapter_label, list_local_network_endpoints

    assert classify_adapter_label("Remote NDIS based Internet Sharing Device", "192.168.137.1") == "USB Cable"
    assert classify_adapter_label("Ethernet 2", "192.168.42.129") == "USB Cable"
    assert classify_adapter_label("Wi-Fi", "192.168.1.25") == "Wi-Fi / Hotspot"
    assert classify_adapter_label("wlan0", "10.0.0.12") == "Wi-Fi / Hotspot"
    assert classify_adapter_label("Ethernet", "192.168.1.50") == "Ethernet"

    endpoints = list_local_network_endpoints(8765, tls_port=8766)
    assert len(endpoints) >= 1
    first = endpoints[0]
    assert first["http_url"].startswith("http://") and first["http_url"].endswith(":8765")
    assert first["https_url"].startswith("https://") and first["https_url"].endswith(":8766")
    assert first["label"]




