from __future__ import annotations

import ctypes
import sys
import uuid
from typing import Any, Callable


class _GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", ctypes.c_ulong),
        ("Data2", ctypes.c_ushort),
        ("Data3", ctypes.c_ushort),
        ("Data4", ctypes.c_ubyte * 8),
    ]

    @classmethod
    def from_uuid(cls, raw: str) -> _GUID:
        u = uuid.UUID(raw)
        data4 = (ctypes.c_ubyte * 8)(*u.bytes[8:])
        return cls(u.time_low, u.time_mid, u.time_hi_version, data4)


def _with_windows_endpoint_volume(fn: Callable[[ctypes.c_void_p], Any]) -> Any:
    """Open the default Windows CoreAudio IAudioEndpointVolume COM interface via pure ctypes."""
    if sys.platform != "win32":
        return None

    ole32 = ctypes.windll.ole32  # type: ignore[attr-defined]
    COINIT_MULTITHREADED = 0x0
    CLSCTX_ALL = 23
    eRender = 0
    eMultimedia = 1

    hr_init = ole32.CoInitializeEx(None, COINIT_MULTITHREADED)
    should_uninit = hr_init in (0, 1)

    enumerator = ctypes.c_void_p()
    device = ctypes.c_void_p()
    endpoint_vol = ctypes.c_void_p()

    try:
        clsid_enum = _GUID.from_uuid("BCDE0395-E52F-467C-8E3D-C4579291692E")
        iid_enum = _GUID.from_uuid("A95664D2-9614-4F35-A746-DE8DB63617E6")
        iid_vol = _GUID.from_uuid("5CDF2C82-841E-4546-9722-0CF74078229A")

        hr = ole32.CoCreateInstance(
            ctypes.byref(clsid_enum),
            None,
            CLSCTX_ALL,
            ctypes.byref(iid_enum),
            ctypes.byref(enumerator),
        )
        if hr != 0 or not enumerator.value:
            return None

        # IMMDeviceEnumerator::GetDefaultAudioEndpoint is vtable slot 4
        enum_vtbl = ctypes.cast(
            ctypes.cast(enumerator, ctypes.POINTER(ctypes.c_void_p))[0],
            ctypes.POINTER(ctypes.c_void_p),
        )
        get_default_fn = ctypes.WINFUNCTYPE(
            ctypes.c_long,
            ctypes.c_void_p,
            ctypes.c_int,
            ctypes.c_int,
            ctypes.POINTER(ctypes.c_void_p),
        )(enum_vtbl[4])
        if get_default_fn(enumerator, eRender, eMultimedia, ctypes.byref(device)) != 0 or not device.value:
            return None

        # IMMDevice::Activate is vtable slot 3
        dev_vtbl = ctypes.cast(
            ctypes.cast(device, ctypes.POINTER(ctypes.c_void_p))[0],
            ctypes.POINTER(ctypes.c_void_p),
        )
        activate_fn = ctypes.WINFUNCTYPE(
            ctypes.c_long,
            ctypes.c_void_p,
            ctypes.POINTER(_GUID),
            ctypes.c_uint32,
            ctypes.c_void_p,
            ctypes.POINTER(ctypes.c_void_p),
        )(dev_vtbl[3])
        if activate_fn(device, ctypes.byref(iid_vol), CLSCTX_ALL, None, ctypes.byref(endpoint_vol)) != 0 or not endpoint_vol.value:
            return None

        return fn(endpoint_vol)
    except Exception:
        return None
    finally:
        for ptr in (endpoint_vol, device, enumerator):
            if ptr.value:
                try:
                    vtbl = ctypes.cast(
                        ctypes.cast(ptr, ctypes.POINTER(ctypes.c_void_p))[0],
                        ctypes.POINTER(ctypes.c_void_p),
                    )
                    release_fn = ctypes.WINFUNCTYPE(ctypes.c_ulong, ctypes.c_void_p)(vtbl[2])
                    release_fn(ptr)
                except Exception:
                    pass
        if should_uninit:
            try:
                ole32.CoUninitialize()
            except Exception:
                pass


def _get_windows_audio_state() -> tuple[int, bool] | None:
    def _read(ep: ctypes.c_void_p) -> tuple[int, bool] | None:
        vtbl = ctypes.cast(
            ctypes.cast(ep, ctypes.POINTER(ctypes.c_void_p))[0],
            ctypes.POINTER(ctypes.c_void_p),
        )
        # Slot 9 = GetMasterVolumeLevelScalar, Slot 15 = GetMute
        get_scalar = ctypes.WINFUNCTYPE(
            ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(ctypes.c_float)
        )(vtbl[9])
        get_mute = ctypes.WINFUNCTYPE(
            ctypes.c_long, ctypes.c_void_p, ctypes.POINTER(ctypes.c_int)
        )(vtbl[15])

        level = ctypes.c_float(0.0)
        muted = ctypes.c_int(0)
        if get_scalar(ep, ctypes.byref(level)) != 0:
            return None
        get_mute(ep, ctypes.byref(muted))
        pct = max(0, min(100, int(round(level.value * 100.0))))
        return pct, bool(muted.value)

    return _with_windows_endpoint_volume(_read)


def _set_windows_volume(percent: int) -> bool:
    clamped = max(0, min(100, int(percent)))

    def _write(ep: ctypes.c_void_p) -> bool:
        vtbl = ctypes.cast(
            ctypes.cast(ep, ctypes.POINTER(ctypes.c_void_p))[0],
            ctypes.POINTER(ctypes.c_void_p),
        )
        # Slot 7 = SetMasterVolumeLevelScalar
        set_scalar = ctypes.WINFUNCTYPE(
            ctypes.c_long, ctypes.c_void_p, ctypes.c_float, ctypes.c_void_p
        )(vtbl[7])
        return set_scalar(ep, ctypes.c_float(clamped / 100.0), None) == 0

    return bool(_with_windows_endpoint_volume(_write))


def _set_windows_mute(muted: bool) -> bool:
    def _write(ep: ctypes.c_void_p) -> bool:
        vtbl = ctypes.cast(
            ctypes.cast(ep, ctypes.POINTER(ctypes.c_void_p))[0],
            ctypes.POINTER(ctypes.c_void_p),
        )
        # Slot 14 = SetMute
        set_mute = ctypes.WINFUNCTYPE(
            ctypes.c_long, ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p
        )(vtbl[14])
        return set_mute(ep, 1 if muted else 0, None) == 0

    return bool(_with_windows_endpoint_volume(_write))


class AudioController:
    """Reads and sets exact Windows master volume (0-100%) and mute state."""

    def __init__(
        self,
        *,
        state_getter: Callable[[], tuple[int, bool] | None] | None = None,
        volume_setter: Callable[[int], bool] | None = None,
        mute_setter: Callable[[bool], bool] | None = None,
    ) -> None:
        self._state_getter = state_getter or _get_windows_audio_state
        self._volume_setter = volume_setter or _set_windows_volume
        self._mute_setter = mute_setter or _set_windows_mute

    def get_status(self) -> dict[str, Any]:
        state = self._state_getter()
        if state is None:
            return {
                "type": "audio_status",
                "ok": False,
                "volume": None,
                "muted": None,
                "message": "Exact volume slider is only supported on Windows.",
            }
        vol, muted = state
        return {
            "type": "audio_status",
            "ok": True,
            "volume": max(0, min(100, int(vol))),
            "muted": bool(muted),
            "message": f"Volume: {vol}%{' (Muted)' if muted else ''}",
        }

    def set_volume(self, value: int | float) -> dict[str, Any]:
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            raise ValueError("audio_set.volume must be a number between 0 and 100")
        target = max(0, min(100, int(round(value))))
        ok = bool(self._volume_setter(target))
        if not ok:
            return {
                "type": "audio_status",
                "ok": False,
                "volume": None,
                "muted": None,
                "message": "Could not set Windows master volume.",
            }
        state = self._state_getter()
        muted = state[1] if state is not None else False
        return {
            "type": "audio_status",
            "ok": True,
            "volume": target,
            "muted": bool(muted),
            "message": f"Volume set to {target}%.",
        }

    def set_mute(self, muted: bool) -> dict[str, Any]:
        ok = bool(self._mute_setter(bool(muted)))
        state = self._state_getter()
        vol = state[0] if state is not None else None
        return {
            "type": "audio_status",
            "ok": ok,
            "volume": vol,
            "muted": bool(muted) if ok else (state[1] if state else None),
            "message": (
                ("Audio muted." if muted else "Audio unmuted.")
                if ok
                else "Could not change mute state."
            ),
        }
