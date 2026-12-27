"use client";

import { useEffect, useState } from "react";
import type { ClientMessage, LaptopStatus, SystemAction } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import type { SystemFeedback } from "@/lib/socket";

interface SystemPanelProps {
  send: (msg: ClientMessage) => boolean;
  systemFeedback: SystemFeedback | null;
  laptopStatus: LaptopStatus | null;
}

type PendingPowerAction = "sleep" | "restart" | "shutdown" | null;

const POWER_LABELS: Record<Exclude<PendingPowerAction, null>, string> = {
  sleep: "Put laptop to sleep?",
  restart: "Restart laptop (5s countdown)?",
  shutdown: "Shut down laptop (5s countdown)?",
};

export function SystemPanel({
  send,
  systemFeedback,
  laptopStatus,
}: SystemPanelProps) {
  const [pendingPower, setPendingPower] = useState<PendingPowerAction>(null);

  // Periodically refresh live battery/CPU/RAM/window while System panel is visible
  useEffect(() => {
    const initial = window.setTimeout(() => {
      send({ type: "status_get" });
    }, 0);
    const id = window.setInterval(() => {
      send({ type: "status_get" });
    }, 5_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(id);
    };
  }, [send]);

  const sendShortcut = (keys: string[]) => {
    triggerHaptic(12);
    send({ type: "shortcut", keys });
  };

  const sendSystem = (action: SystemAction, value?: number, confirm?: boolean) => {
    triggerHaptic(14);
    send({ type: "system", action, value, confirm });
  };

  const triggerPrivacyShield = (mode: "hide_mute" | "lock_mute") => {
    triggerHaptic(22);
    send({ type: "privacy_shield", mode });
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
      {/* Live Laptop Health Monitor */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
            Live Laptop Status
          </span>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              send({ type: "status_get" });
            }}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] font-medium text-zinc-300 active:bg-zinc-800"
          >
            ↻ Refresh
          </button>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-center">
            <p className="text-[10px] font-medium text-zinc-400 uppercase">Battery</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-emerald-400">
              {laptopStatus?.battery_percent !== null &&
              laptopStatus?.battery_percent !== undefined
                ? `${laptopStatus.charging ? "⚡" : ""}${laptopStatus.battery_percent}%`
                : "AC / N/A"}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-center">
            <p className="text-[10px] font-medium text-zinc-400 uppercase">CPU</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-sky-400">
              {laptopStatus?.cpu_percent !== null &&
              laptopStatus?.cpu_percent !== undefined
                ? `${laptopStatus.cpu_percent}%`
                : "—"}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-center">
            <p className="text-[10px] font-medium text-zinc-400 uppercase">RAM</p>
            <p className="mt-0.5 font-mono text-sm font-bold text-amber-300">
              {laptopStatus?.ram_percent !== null &&
              laptopStatus?.ram_percent !== undefined
                ? `${laptopStatus.ram_percent}%`
                : "—"}
            </p>
            {laptopStatus?.ram_used_gb !== null &&
              laptopStatus?.ram_used_gb !== undefined &&
              laptopStatus?.ram_total_gb !== null &&
              laptopStatus?.ram_total_gb !== undefined && (
                <p className="font-mono text-[9px] text-zinc-500">
                  {laptopStatus.ram_used_gb}/{laptopStatus.ram_total_gb} GB
                </p>
              )}
          </div>
        </div>

        {laptopStatus?.active_window && (
          <p className="mt-2 truncate rounded-lg bg-zinc-950 px-2.5 py-1.5 text-[11px] text-zinc-300">
            <span className="text-zinc-500">Active: </span>
            {laptopStatus.active_window}
          </p>
        )}
      </div>

      {/* Privacy Boss Key */}
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3.5">
        <span className="text-xs font-semibold tracking-wide text-amber-300 uppercase">
          Privacy Boss Key (1-Tap)
        </span>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => triggerPrivacyShield("hide_mute")}
            className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 text-xs font-semibold text-amber-200 active:scale-95 active:bg-amber-500/25"
          >
            <span>🛡 Mute &amp; Hide All</span>
          </button>
          <button
            type="button"
            onClick={() => triggerPrivacyShield("lock_mute")}
            className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-red-900/60 bg-red-950/40 text-xs font-semibold text-red-200 active:scale-95 active:bg-red-900/50"
          >
            <span>🔒 Mute &amp; Lock</span>
          </button>
        </div>
      </div>

      {/* Window Snap Controls */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          Window Controls
        </span>
        <div className="mt-2.5 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => sendShortcut(["win", "left"])}
            className="flex h-12 flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span>◧ Snap Left</span>
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["win", "up"])}
            className="flex h-12 flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span>⬜ Maximize</span>
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["win", "right"])}
            className="flex h-12 flex-col items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
          >
            <span>◨ Snap Right</span>
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["win", "down"])}
            className="flex h-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
          >
            Minimize
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["alt", "tab"])}
            className="flex h-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
          >
            Switch App
          </button>
          <button
            type="button"
            onClick={() => sendShortcut(["win", "d"])}
            className="flex h-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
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
