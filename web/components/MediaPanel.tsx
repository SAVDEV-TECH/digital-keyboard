"use client";

import { useState } from "react";
import type { ClientMessage, SpecialKeyName } from "@/lib/protocol";
import { useRepeatAction } from "@/lib/useRepeatAction";

interface MediaPanelProps {
  send: (msg: ClientMessage) => boolean;
}

function vibrate(ms = 12) {
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

export function MediaPanel({ send }: MediaPanelProps) {
  const [lastAction, setLastAction] = useState<string | null>(null);

  const tapMediaKey = (key: SpecialKeyName, label: string) => {
    vibrate(12);
    send({ type: "key", key, action: "tap" });
    setLastAction(label);
    window.setTimeout(() => {
      setLastAction((curr) => (curr === label ? null : curr));
    }, 300);
  };

  const volDownRepeat = useRepeatAction(() => {
    vibrate(8);
    send({ type: "key", key: "volume_down", action: "tap" });
    setLastAction("Volume Down");
  });

  const volUpRepeat = useRepeatAction(() => {
    vibrate(8);
    send({ type: "key", key: "volume_up", action: "tap" });
    setLastAction("Volume Up");
  });

  return (
    <div className="flex flex-col gap-3">
      {/* Playback controls */}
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
          onClick={() => tapMediaKey("media_play_pause", "Play / Pause")}
          className="mb-3 flex h-20 w-full items-center justify-center gap-3 rounded-2xl bg-emerald-600 text-lg font-semibold text-white transition-transform active:scale-[0.98] active:bg-emerald-500"
        >
          <span aria-hidden="true" className="text-2xl">
            ⏯
          </span>
          <span>Play / Pause</span>
        </button>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => tapMediaKey("media_previous", "Previous Track")}
            className="flex h-16 items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 text-base font-medium text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span aria-hidden="true" className="text-xl">
              ⏮
            </span>
            <span>Previous</span>
          </button>

          <button
            type="button"
            onClick={() => tapMediaKey("media_next", "Next Track")}
            className="flex h-16 items-center justify-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 text-base font-medium text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span>Next</span>
            <span aria-hidden="true" className="text-xl">
              ⏭
            </span>
          </button>
        </div>
      </div>

      {/* Volume controls */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
            Volume
          </span>
          <span className="text-[11px] text-zinc-500">Hold − or + to repeat</span>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            aria-label="Volume Down"
            {...volDownRepeat}
            className="flex h-18 flex-col items-center justify-center gap-1 rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-100 select-none active:scale-95 active:bg-zinc-800"
          >
            <span aria-hidden="true" className="text-xl">
              🔉
            </span>
            <span className="text-xs font-semibold">Vol −</span>
          </button>

          <button
            type="button"
            aria-label="Mute"
            onClick={() => tapMediaKey("volume_mute", "Mute Toggle")}
            className="flex h-18 flex-col items-center justify-center gap-1 rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-200 select-none active:scale-95 active:bg-amber-500/20"
          >
            <span aria-hidden="true" className="text-xl">
              🔇
            </span>
            <span className="text-xs font-semibold">Mute</span>
          </button>

          <button
            type="button"
            aria-label="Volume Up"
            {...volUpRepeat}
            className="flex h-18 flex-col items-center justify-center gap-1 rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-100 select-none active:scale-95 active:bg-zinc-800"
          >
            <span aria-hidden="true" className="text-xl">
              🔊
            </span>
            <span className="text-xs font-semibold">Vol +</span>
          </button>
        </div>
      </div>

      <p className="px-1 text-center text-xs text-zinc-500">
        Controls system volume and active media players (YouTube, Spotify, VLC, browser video).
      </p>
    </div>
  );
}
