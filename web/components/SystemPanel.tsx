"use client";

import { useState } from "react";
import type { ClientMessage, SystemAction } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import type { SystemFeedback } from "@/lib/socket";

interface SystemPanelProps {
  send: (msg: ClientMessage) => boolean;
  systemFeedback: SystemFeedback | null;
}

type PendingPowerAction = "sleep" | "restart" | "shutdown" | null;

const POWER_LABELS: Record<Exclude<PendingPowerAction, null>, string> = {
  sleep: "Put laptop to sleep?",
  restart: "Restart laptop (5s countdown)?",
  shutdown: "Shut down laptop (5s countdown)?",
};

export function SystemPanel({ send, systemFeedback }: SystemPanelProps) {
  const [pendingPower, setPendingPower] = useState<PendingPowerAction>(null);

  const sendShortcut = (keys: string[]) => {
    triggerHaptic(12);
    send({ type: "shortcut", keys });
  };

  const sendSystem = (action: SystemAction, value?: number, confirm?: boolean) => {
    triggerHaptic(14);
    send({ type: "system", action, value, confirm });
  };

  const confirmPower = () => {
    if (!pendingPower) return;
    sendSystem(pendingPower, undefined, true);
    setPendingPower(null);
  };

  const brightnessLevel =
    typeof systemFeedback?.brightness === "number"
      ? systemFeedback.brightness
      : null;

  const canCancelShutdown =
    systemFeedback?.ok &&
    (systemFeedback.action === "restart" || systemFeedback.action === "shutdown");

  return (
    <div className="flex flex-col gap-3">
      {/* Window Snap Controls */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          Window Controls
        </span>
        <div className="mt-2.5 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => sendShortcut(["win", "left"])}
            className="flex h-13 flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span>◧ Snap Left</span>
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["win", "up"])}
            className="flex h-13 flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span>⬜ Maximize</span>
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["win", "right"])}
            className="flex h-13 flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span>◨ Snap Right</span>
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["win", "down"])}
            className="flex h-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
          >
            Minimize
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["alt", "tab"])}
            className="flex h-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
          >
            Switch App
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["win", "d"])}
            className="flex h-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
          >
            Desktop
          </button>
        </div>
      </div>

      {/* Screen Brightness Controls */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
            Screen Brightness
          </span>
          <span className="font-mono text-xs text-emerald-400">
            {brightnessLevel !== null ? `${brightnessLevel}%` : "Laptop panel"}
          </span>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => sendSystem("brightness_down")}
            className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 text-sm font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span aria-hidden="true">🔅</span>
            <span>Dimmer −10%</span>
          </button>
          <button
            type="button"
            onClick={() => sendSystem("brightness_up")}
            className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 text-sm font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span aria-hidden="true">🔆</span>
            <span>Brighter +10%</span>
          </button>
        </div>

        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {[25, 50, 75, 100].map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => sendSystem("brightness_set", pct)}
              className="h-9 rounded-lg border border-zinc-800 bg-zinc-950 font-mono text-xs font-medium text-zinc-300 active:bg-zinc-800"
            >
              {pct}%
            </button>
          ))}
        </div>
      </div>

      {/* Power Controls with Confirmation */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          Power Controls
        </span>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => sendSystem("lock")}
            className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 text-sm font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span>🔒 Lock</span>
          </button>
          <button
            type="button"
            onClick={() => setPendingPower("sleep")}
            className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 text-sm font-semibold text-amber-200 active:scale-95 active:bg-amber-500/20"
          >
            <span>🌙 Sleep</span>
          </button>
          <button
            type="button"
            onClick={() => setPendingPower("restart")}
            className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-red-900/60 bg-red-950/30 text-sm font-semibold text-red-200 active:scale-95 active:bg-red-900/40"
          >
            <span>↻ Restart</span>
          </button>
          <button
            type="button"
            onClick={() => setPendingPower("shutdown")}
            className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-red-900/60 bg-red-950/30 text-sm font-semibold text-red-200 active:scale-95 active:bg-red-900/40"
          >
            <span>⏻ Shut Down</span>
          </button>
        </div>

        {/* Inline confirmation banner */}
        {pendingPower && (
          <div
            role="alertdialog"
            aria-label="Confirm power action"
            className="mt-3 flex flex-col gap-2 rounded-xl border border-red-500/40 bg-red-950/50 p-3"
          >
            <p className="text-xs font-semibold text-red-200">
              {POWER_LABELS[pendingPower]}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingPower(null)}
                className="h-10 rounded-lg border border-zinc-700 bg-zinc-900 text-xs font-semibold text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPower}
                className="h-10 rounded-lg bg-red-600 text-xs font-semibold text-white active:bg-red-500"
              >
                Confirm
              </button>
            </div>
          </div>
        )}

        {systemFeedback && (
          <div
            role="status"
            className={`mt-3 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
              systemFeedback.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-200"
            }`}
          >
            <span>{systemFeedback.message}</span>
            {canCancelShutdown && (
              <button
                type="button"
                onClick={() => sendSystem("cancel_shutdown")}
                className="shrink-0 rounded-lg bg-zinc-900 px-2.5 py-1 text-xs font-semibold text-white"
              >
                Abort
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
