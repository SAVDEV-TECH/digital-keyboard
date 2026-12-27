"use client";

import { useEffect, useRef, useState } from "react";
import type { AudioStatus, ClientMessage, SpecialKeyName } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import { useRepeatAction } from "@/lib/useRepeatAction";

interface MediaPanelProps {
  send: (msg: ClientMessage) => boolean;
  audioStatus: AudioStatus | null;
}

type RemotePreset = "system" | "youtube" | "streaming" | "browser";

const PRESETS: { id: RemotePreset; label: string }[] = [
  { id: "system", label: "System" },
  { id: "youtube", label: "YouTube" },
  { id: "streaming", label: "Video/VLC" },
  { id: "browser", label: "Browser" },
];

export function MediaPanel({ send, audioStatus }: MediaPanelProps) {
  const [preset, setPreset] = useState<RemotePreset>("system");
  const [lastAction, setLastAction] = useState<string | null>(null);
  const [sliderDraft, setSliderDraft] = useState<number | null>(null);
  const throttleRef = useRef<number>(0);

  // Query initial exact Windows volume when Media panel mounts
  useEffect(() => {
    const id = window.setTimeout(() => {
      send({ type: "audio_get" });
    }, 0);
    return () => window.clearTimeout(id);
  }, [send]);

  const flash = (label: string) => {
    setLastAction(label);
    window.setTimeout(() => {
      setLastAction((curr) => (curr === label ? null : curr));
    }, 350);
  };

  const tapKey = (key: SpecialKeyName | string, label: string) => {
    triggerHaptic(12);
    send({ type: "key", key, action: "tap" });
    flash(label);
  };

  const tapShortcut = (keys: string[], label: string) => {
    triggerHaptic(12);
    send({ type: "shortcut", keys });
    flash(label);
  };

  const tapText = (value: string, label: string) => {
    triggerHaptic(12);
    send({ type: "text", value });
    flash(label);
  };

  const sendVolumeExact = (val: number, immediate = false) => {
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    const now = Date.now();
    if (immediate || now - throttleRef.current >= 60) {
      throttleRef.current = now;
      send({ type: "audio_set", volume: clamped });
    }
  };

  const volDownRepeat = useRepeatAction(() => {
    triggerHaptic(8);
    send({ type: "key", key: "volume_down", action: "tap" });
    flash("Volume Down");
    window.setTimeout(() => send({ type: "audio_get" }), 120);
  });

  const volUpRepeat = useRepeatAction(() => {
    triggerHaptic(8);
    send({ type: "key", key: "volume_up", action: "tap" });
    flash("Volume Up");
    window.setTimeout(() => send({ type: "audio_get" }), 120);
  });

  const displayedVolume =
    sliderDraft !== null
      ? sliderDraft
      : typeof audioStatus?.volume === "number"
        ? audioStatus.volume
        : 50;

  const isMuted = Boolean(audioStatus?.muted);

  const tileBtn =
    "flex h-14 flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 px-2 text-xs font-semibold text-zinc-100 select-none active:scale-95 active:bg-zinc-800";

  return (
    <div className="flex flex-col gap-3">
      {/* Remote preset switcher */}
      <div className="grid grid-cols-4 gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-1">
        {PRESETS.map((p) => {
          const active = preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                triggerHaptic(8);
                setPreset(p.id);
              }}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? "bg-emerald-600 text-white"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {preset === "system" && (
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
              Playback
            </span>
            {lastAction && (
              <span className="text-xs font-medium text-emerald-400">
                {lastAction}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => tapKey("media_play_pause", "Play / Pause")}
            className="mb-3 flex h-16 w-full items-center justify-center gap-3 rounded-2xl bg-emerald-600 text-lg font-semibold text-white transition-transform active:scale-[0.98] active:bg-emerald-500"
          >
            <span aria-hidden="true" className="text-2xl">
              ⏯
            </span>
            <span>Play / Pause</span>
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => tapKey("media_previous", "Previous Track")}
              className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 text-base font-medium text-zinc-100 active:scale-95 active:bg-zinc-800"
            >
              <span aria-hidden="true" className="text-xl">
                ⏮
              </span>
              <span>Previous</span>
            </button>

            <button
              type="button"
              onClick={() => tapKey("media_next", "Next Track")}
              className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 text-base font-medium text-zinc-100 active:scale-95 active:bg-zinc-800"
            >
              <span>Next</span>
              <span aria-hidden="true" className="text-xl">
                ⏭
              </span>
            </button>
          </div>
        </div>
      )}

      {preset === "youtube" && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
              YouTube Remote
            </span>
            {lastAction && (
              <span className="text-xs font-medium text-emerald-400">
                {lastAction}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => tapKey("j", "Rewind 10s")}
              className="flex h-16 flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-sm font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
            >
              <span>⏪ −10s</span>
              <span className="font-mono text-[10px] text-zinc-400">J</span>
            </button>
            <button
              type="button"
              onClick={() => tapKey("k", "Play / Pause")}
              className="flex h-16 flex-col items-center justify-center rounded-2xl bg-emerald-600 text-sm font-semibold text-white active:scale-95 active:bg-emerald-500"
            >
              <span>⏯ Play</span>
              <span className="font-mono text-[10px] text-emerald-100">K</span>
            </button>
            <button
              type="button"
              onClick={() => tapKey("l", "Forward 10s")}
              className="flex h-16 flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-sm font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
            >
              <span>+10s ⏩</span>
              <span className="font-mono text-[10px] text-zinc-400">L</span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => tapKey("f", "Fullscreen")}
              className={tileBtn}
            >
              <span>⛶ Full</span>
            </button>
            <button
              type="button"
              onClick={() => tapKey("t", "Theater")}
              className={tileBtn}
            >
              <span>▭ Theater</span>
            </button>
            <button
              type="button"
              onClick={() => tapKey("c", "Captions")}
              className={tileBtn}
            >
              <span>CC Subs</span>
            </button>
            <button
              type="button"
              onClick={() => tapKey("m", "Mute Video")}
              className={tileBtn}
            >
              <span>🔇 Mute</span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => tapKey("left", "Back 5s")}
              className={tileBtn}
            >
              <span>← 5s</span>
            </button>
            <button
              type="button"
              onClick={() => tapKey("right", "Ahead 5s")}
              className={tileBtn}
            >
              <span>5s →</span>
            </button>
            <button
              type="button"
              onClick={() => tapText("<", "Slower")}
              className={tileBtn}
            >
              <span>Speed −</span>
            </button>
            <button
              type="button"
              onClick={() => tapText(">", "Faster")}
              className={tileBtn}
            >
              <span>Speed +</span>
            </button>
          </div>
        </div>
      )}

      {preset === "streaming" && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
              Netflix &amp; VLC Remote
            </span>
            {lastAction && (
              <span className="text-xs font-medium text-emerald-400">
                {lastAction}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => tapKey("left", "Seek Back")}
              className="flex h-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-sm font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
            >
              ⏪ Back
            </button>
            <button
              type="button"
              onClick={() => tapKey("space", "Play / Pause")}
              className="flex h-16 items-center justify-center rounded-2xl bg-emerald-600 text-sm font-semibold text-white active:scale-95 active:bg-emerald-500"
            >
              ⏯ Space
            </button>
            <button
              type="button"
              onClick={() => tapKey("right", "Seek Ahead")}
              className="flex h-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-sm font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
            >
              Ahead ⏩
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => tapKey("f", "Fullscreen")}
              className={tileBtn}
            >
              <span>⛶ Fullscreen</span>
            </button>
            <button
              type="button"
              onClick={() => tapKey("s", "Skip Intro")}
              className={tileBtn}
            >
              <span>⏭ Skip Intro</span>
            </button>
            <button
              type="button"
              onClick={() => tapKey("m", "Mute Player")}
              className={tileBtn}
            >
              <span>🔇 Mute</span>
            </button>
          </div>
        </div>
      )}

      {preset === "browser" && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
              Browser Remote
            </span>
            {lastAction && (
              <span className="text-xs font-medium text-emerald-400">
                {lastAction}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => tapShortcut(["alt", "left"], "Back")}
              className={tileBtn}
            >
              <span>← Back</span>
            </button>
            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "r"], "Reload")}
              className={tileBtn}
            >
              <span>↻ Reload</span>
            </button>
            <button
              type="button"
              onClick={() => tapShortcut(["alt", "right"], "Forward")}
              className={tileBtn}
            >
              <span>Forward →</span>
            </button>

            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "shift", "tab"], "Prev Tab")}
              className={tileBtn}
            >
              <span>⇤ Prev Tab</span>
            </button>
            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "t"], "New Tab")}
              className={tileBtn}
            >
              <span>+ New Tab</span>
            </button>
            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "tab"], "Next Tab")}
              className={tileBtn}
            >
              <span>Next Tab ⇥</span>
            </button>

            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "w"], "Close Tab")}
              className={tileBtn}
            >
              <span>✕ Close Tab</span>
            </button>
            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "shift", "t"], "Reopen Tab")}
              className={tileBtn}
            >
              <span>↺ Reopen</span>
            </button>
            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "l"], "Address Bar")}
              className={tileBtn}
            >
              <span>🔍 Address</span>
            </button>

            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "minus"], "Zoom Out")}
              className={tileBtn}
            >
              <span>Zoom −</span>
            </button>
            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "0"], "Reset Zoom")}
              className={tileBtn}
            >
              <span>100%</span>
            </button>
            <button
              type="button"
              onClick={() => tapShortcut(["ctrl", "equal"], "Zoom In")}
              className={tileBtn}
            >
              <span>Zoom +</span>
            </button>
          </div>
        </div>
      )}

      {/* Always-accessible Exact Master Volume Slider + Quick Buttons */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
            Master Volume
          </span>
          <span className="font-mono text-xs font-semibold text-emerald-400">
            {isMuted
              ? "Muted"
              : typeof audioStatus?.volume === "number" || sliderDraft !== null
                ? `${displayedVolume}%`
                : "Windows Audio"}
          </span>
        </div>

        {/* Exact 0-100% volume slider */}
        <input
          type="range"
          aria-label="Master volume slider"
          min={0}
          max={100}
          step={1}
          value={displayedVolume}
          onChange={(e) => {
            const val = Number(e.target.value);
            setSliderDraft(val);
            sendVolumeExact(val, false);
          }}
          onPointerUp={() => {
            if (sliderDraft !== null) {
              sendVolumeExact(sliderDraft, true);
              setSliderDraft(null);
            }
          }}
          className="h-2 w-full accent-emerald-500"
        />

        {/* Quick volume presets */}
        <div className="grid grid-cols-5 gap-1.5">
          {[0, 25, 50, 75, 100].map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setSliderDraft(null);
                sendVolumeExact(pct, true);
                flash(`Volume ${pct}%`);
              }}
              className="h-8 rounded-lg border border-zinc-800 bg-zinc-950 font-mono text-[11px] font-medium text-zinc-300 active:bg-zinc-800"
            >
              {pct}%
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            aria-label="Volume Down"
            {...volDownRepeat}
            className="flex h-13 flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-100 select-none active:scale-95 active:bg-zinc-800"
          >
            <span className="text-xs font-semibold">🔉 Vol −</span>
          </button>

          <button
            type="button"
            aria-label="Mute"
            onClick={() => {
              if (audioStatus?.ok) {
                triggerHaptic(12);
                send({ type: "audio_mute", muted: !isMuted });
                flash(!isMuted ? "Muted" : "Unmuted");
              } else {
                tapKey("volume_mute", "Mute Toggle");
              }
            }}
            className="flex h-13 flex-col items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-200 select-none active:scale-95 active:bg-amber-500/20"
          >
            <span className="text-xs font-semibold">
              {isMuted ? "🔊 Unmute" : "🔇 Mute"}
            </span>
          </button>

          <button
            type="button"
            aria-label="Volume Up"
            {...volUpRepeat}
            className="flex h-13 flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-100 select-none active:scale-95 active:bg-zinc-800"
          >
            <span className="text-xs font-semibold">🔊 Vol +</span>
          </button>
        </div>
      </div>
    </div>
  );
}
