"use client";

import { useEffect, useState } from "react";
import type {
  ClientMessage,
  LaptopStatus,
  SystemAction,
  TimerAction,
  TimerStatus,
} from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import type { SystemFeedback } from "@/lib/socket";

interface SystemPanelProps {
  send: (msg: ClientMessage) => boolean;
  systemFeedback: SystemFeedback | null;
  laptopStatus: LaptopStatus | null;
  timerStatus: TimerStatus | null;
}

type PendingPowerAction = "sleep" | "restart" | "shutdown" | null;

const POWER_LABELS: Record<Exclude<PendingPowerAction, null>, string> = {
  sleep: "Put laptop to sleep?",
  restart: "Restart laptop (5s countdown)?",
  shutdown: "Shut down laptop (5s countdown)?",
};

function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function SystemPanel({
  send,
  systemFeedback,
  laptopStatus,
  timerStatus,
}: SystemPanelProps) {
  const [pendingPower, setPendingPower] = useState<PendingPowerAction>(null);
  const [timerAction, setTimerAction] = useState<TimerAction>("sleep");
  const [toastInput, setToastInput] = useState<string>("");
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Periodically refresh live battery/CPU/RAM/window & timer while System panel is visible
  useEffect(() => {
    const initial = window.setTimeout(() => {
      send({ type: "status_get" });
      send({ type: "timer_get" });
    }, 0);
    const id = window.setInterval(() => {
      send({ type: "status_get" });
    }, 5_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(id);
    };
  }, [send]);

  // 1-second local countdown tick while a timer is active
  useEffect(() => {
    if (!timerStatus?.active) return;
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerStatus?.active]);

  const liveRemaining =
    timerStatus?.active && timerStatus.synced_at
      ? Math.max(
          0,
          timerStatus.remaining_seconds -
            Math.max(0, Math.floor((nowTick - timerStatus.synced_at) / 1000)),
        )
      : (timerStatus?.remaining_seconds ?? 0);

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

  const handleSendToast = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = toastInput.trim();
    if (!cleaned) return;
    triggerHaptic(12);
    send({ type: "notify_laptop", message: cleaned });
    setToastInput("");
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

      {/* V6: Find My Laptop Chime & Screen Toast */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
            Find &amp; Notify Laptop
          </span>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(18);
              send({ type: "find_laptop" });
            }}
            className="rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white active:scale-95 active:bg-sky-500"
          >
            🔔 Ring Laptop
          </button>
        </div>

        <form onSubmit={handleSendToast} className="flex gap-2">
          <input
            type="text"
            maxLength={240}
            aria-label="Popup message to send to laptop"
            placeholder="Send a popup message to laptop screen..."
            value={toastInput}
            onChange={(e) => setToastInput(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!toastInput.trim()}
            className="shrink-0 rounded-xl border border-zinc-700 bg-zinc-800 px-3 text-xs font-semibold text-white active:scale-95 disabled:opacity-40"
          >
            Toast
          </button>
        </form>
      </div>

      {/* V6: Sleep / Shutdown Countdown Timer */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
            Auto-Sleep / Power Timer
          </span>
          {timerStatus?.active && liveRemaining > 0 && (
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-emerald-300">
              {timerStatus.action} in {formatCountdown(liveRemaining)}
            </span>
          )}
        </div>

        {timerStatus?.active && liveRemaining > 0 ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
            <div>
              <p className="text-xs font-semibold text-emerald-200 capitalize">
                Scheduled: {timerStatus.action}
              </p>
              <p className="font-mono text-lg font-bold text-white">
                {formatCountdown(liveRemaining)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(14);
                send({ type: "timer_cancel" });
              }}
              className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white active:scale-95 active:bg-red-500"
            >
              Cancel Timer
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-zinc-950 p-1 text-xs">
              {(
                [
                  { id: "sleep", label: "Sleep" },
                  { id: "lock", label: "Lock" },
                  { id: "shutdown", label: "Shut Down" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTimerAction(opt.id)}
                  className={`h-8 rounded-lg font-semibold ${
                    timerAction === opt.id
                      ? "bg-zinc-800 text-white"
                      : "text-zinc-400"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[15, 30, 60, 90].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    triggerHaptic(12);
                    send({ type: "timer_set", action: timerAction, minutes: mins });
                  }}
                  className="h-10 rounded-xl border border-zinc-800 bg-zinc-950 font-mono text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
                >
                  {mins}m
                </button>
              ))}
            </div>
          </>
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
