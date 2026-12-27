"use client";

import { useState } from "react";
import type { ClientMessage } from "@/lib/protocol";

interface PresentationPanelProps {
  send: (msg: ClientMessage) => boolean;
}

type SlideKeyMode = "arrows" | "page";

function vibrate(ms = 14) {
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

export function PresentationPanel({ send }: PresentationPanelProps) {
  const [keyMode, setKeyMode] = useState<SlideKeyMode>("arrows");
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [slideDelta, setSlideDelta] = useState<number>(0);
  const [lastCue, setLastCue] = useState<string>("");

  const goNext = () => {
    vibrate(14);
    send({
      type: "key",
      key: keyMode === "arrows" ? "right" : "page_down",
      action: "tap",
    });
    setSlideDelta((n) => n + 1);
    setLastCue("Next slide");
  };

  const goPrev = () => {
    vibrate(14);
    send({
      type: "key",
      key: keyMode === "arrows" ? "left" : "page_up",
      action: "tap",
    });
    setSlideDelta((n) => n - 1);
    setLastCue("Previous slide");
  };

  const startFromBeginning = () => {
    vibrate(16);
    send({ type: "key", key: "f5", action: "tap" });
    setSlideDelta(0);
    setLastCue("Started slideshow (F5)");
  };

  const startFromCurrent = () => {
    vibrate(16);
    send({ type: "shortcut", keys: ["shift", "f5"] });
    setLastCue("Started from current slide");
  };

  const toggleBlank = () => {
    vibrate(12);
    send({ type: "key", key: "b", action: "tap" });
    setLastCue("Toggled black screen (B)");
  };

  const endShow = () => {
    vibrate(16);
    send({ type: "key", key: "esc", action: "tap" });
    setLastCue("Ended slideshow (Esc)");
  };

  const controls = (
    <div
      className={
        isFullscreen
          ? "fixed inset-0 z-50 mx-auto flex h-dvh w-full max-w-lg flex-col gap-3 bg-zinc-950 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          : "flex flex-col gap-3"
      }
    >
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">
            Presentation Remote
          </span>
          {lastCue && (
            <span className="rounded-md bg-zinc-900 px-2 py-0.5 text-[11px] text-emerald-400">
              {lastCue}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsFullscreen((v) => !v)}
          className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 active:bg-zinc-800"
        >
          {isFullscreen ? "Exit Full Screen" : "Full Screen"}
        </button>
      </div>

      {/* Main huge Next / Previous slide buttons */}
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <button
          type="button"
          onClick={goNext}
          className={`flex w-full flex-col items-center justify-center gap-1 rounded-3xl bg-emerald-600 text-white shadow-lg transition-transform active:scale-[0.98] active:bg-emerald-500 ${
            isFullscreen ? "flex-[2]" : "h-40"
          }`}
        >
          <span className="text-3xl font-bold">Next Slide →</span>
          <span className="font-mono text-xs text-emerald-100/80">
            {keyMode === "arrows" ? "Right Arrow" : "Page Down"}
            {slideDelta !== 0 ? ` · ${slideDelta > 0 ? `+${slideDelta}` : slideDelta}` : ""}
          </span>
        </button>

        <button
          type="button"
          onClick={goPrev}
          className={`flex w-full flex-col items-center justify-center gap-1 rounded-3xl border border-zinc-700 bg-zinc-900 text-zinc-100 transition-transform active:scale-[0.98] active:bg-zinc-800 ${
            isFullscreen ? "flex-1" : "h-24"
          }`}
        >
          <span className="text-xl font-semibold">← Previous Slide</span>
          <span className="font-mono text-xs text-zinc-400">
            {keyMode === "arrows" ? "Left Arrow" : "Page Up"}
          </span>
        </button>
      </div>

      {/* Slideshow quick keys */}
      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={startFromBeginning}
          className="flex h-14 flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
        >
          <span>Start</span>
          <span className="font-mono text-[10px] text-zinc-400">F5</span>
        </button>
        <button
          type="button"
          onClick={startFromCurrent}
          className="flex h-14 flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
        >
          <span>Current</span>
          <span className="font-mono text-[10px] text-zinc-400">Shift+F5</span>
        </button>
        <button
          type="button"
          onClick={toggleBlank}
          className="flex h-14 flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
        >
          <span>Blank</span>
          <span className="font-mono text-[10px] text-zinc-400">B</span>
        </button>
        <button
          type="button"
          onClick={endShow}
          className="flex h-14 flex-col items-center justify-center rounded-2xl border border-red-900/60 bg-red-950/30 text-xs font-semibold text-red-200 active:scale-95 active:bg-red-900/40"
        >
          <span>End</span>
          <span className="font-mono text-[10px] text-red-300/80">Esc</span>
        </button>
      </div>

      {/* Key mode selector */}
      <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs">
        <span className="text-zinc-400">Slide navigation keys</span>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-950 p-0.5">
          <button
            type="button"
            onClick={() => setKeyMode("arrows")}
            className={`rounded-md px-2.5 py-1 font-medium ${
              keyMode === "arrows"
                ? "bg-zinc-800 text-white"
                : "text-zinc-400"
            }`}
          >
            Arrows
          </button>
          <button
            type="button"
            onClick={() => setKeyMode("page")}
            className={`rounded-md px-2.5 py-1 font-medium ${
              keyMode === "page"
                ? "bg-zinc-800 text-white"
                : "text-zinc-400"
            }`}
          >
            PgUp/Dn
          </button>
        </div>
      </div>
    </div>
  );

  return controls;
}
