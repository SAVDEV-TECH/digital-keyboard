"use client";

import type { ClientMessage, ModifierKeyName, SpecialKeyName } from "@/lib/protocol";
import { useRepeatAction } from "@/lib/useRepeatAction";

interface KeysTabProps {
  send: (msg: ClientMessage) => boolean;
  heldModifiers: Record<ModifierKeyName, boolean>;
  onToggleModifier: (mod: ModifierKeyName) => void;
  onReleaseAllModifiers: () => void;
}

const MODIFIERS: { key: ModifierKeyName; label: string }[] = [
  { key: "ctrl", label: "Ctrl" },
  { key: "alt", label: "Alt" },
  { key: "shift", label: "Shift" },
  { key: "win", label: "Win" },
];

const NAV_KEYS: { key: SpecialKeyName; label: string }[] = [
  { key: "esc", label: "Esc" },
  { key: "tab", label: "Tab" },
  { key: "insert", label: "Ins" },
  { key: "delete", label: "Del" },
  { key: "home", label: "Home" },
  { key: "end", label: "End" },
  { key: "page_up", label: "PgUp" },
  { key: "page_down", label: "PgDn" },
  { key: "print_screen", label: "PrtSc" },
  { key: "caps_lock", label: "Caps" },
  { key: "space", label: "Space" },
  { key: "enter", label: "Enter" },
];

const FUNCTION_KEYS: SpecialKeyName[] = [
  "f1",
  "f2",
  "f3",
  "f4",
  "f5",
  "f6",
  "f7",
  "f8",
  "f9",
  "f10",
  "f11",
  "f12",
];

function vibrate(ms = 12) {
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

function RepeatKey({
  label,
  ariaLabel,
  onTrigger,
  className = "",
}: {
  label: string;
  ariaLabel: string;
  onTrigger: () => void;
  className?: string;
}) {
  const handlers = useRepeatAction(onTrigger, 10);
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      {...handlers}
      className={`flex h-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-base font-semibold text-zinc-100 select-none active:scale-95 active:bg-zinc-700 ${className}`}
    >
      {label}
    </button>
  );
}

export function KeysTab({
  send,
  heldModifiers,
  onToggleModifier,
  onReleaseAllModifiers,
}: KeysTabProps) {
  const anyHeld = Object.values(heldModifiers).some(Boolean);

  const tapKey = (key: string) => {
    vibrate(12);
    send({ type: "key", key, action: "tap" });
  };

  return (
    <section
      aria-label="Special keys tab"
      className="flex flex-col gap-3 pb-2"
    >
      {/* Holdable Modifiers */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
            Modifiers (tap to hold)
          </span>
          {anyHeld && (
            <button
              type="button"
              onClick={() => {
                vibrate(8);
                onReleaseAllModifiers();
              }}
              className="rounded-lg bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300 active:bg-amber-500/25"
            >
              Release all
            </button>
          )}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {MODIFIERS.map(({ key, label }) => {
            const active = heldModifiers[key];
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  vibrate(12);
                  onToggleModifier(key);
                }}
                className={`flex h-12 items-center justify-center rounded-xl border text-sm font-semibold transition-colors active:scale-95 ${
                  active
                    ? "border-emerald-400 bg-emerald-600 text-white shadow-sm shadow-emerald-950"
                    : "border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Navigation & System Keys */}
      <div className="flex flex-col gap-1.5">
        <span className="px-1 text-xs font-medium tracking-wide text-zinc-400 uppercase">
          Navigation &amp; System
        </span>
        <div className="grid grid-cols-4 gap-2">
          {NAV_KEYS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              onClick={() => tapKey(key)}
              className="flex h-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-sm font-medium text-zinc-100 active:scale-95 active:bg-zinc-700"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Arrow pad + Backspace */}
      <div className="flex flex-col gap-1.5">
        <span className="px-1 text-xs font-medium tracking-wide text-zinc-400 uppercase">
          Arrows (hold to repeat)
        </span>
        <div className="grid grid-cols-3 gap-2">
          <RepeatKey
            label="⌫"
            ariaLabel="Backspace"
            onTrigger={() => send({ type: "backspace", count: 1 })}
            className="text-zinc-300"
          />
          <RepeatKey
            label="↑"
            ariaLabel="Up arrow"
            onTrigger={() => send({ type: "key", key: "up", action: "tap" })}
          />
          <button
            type="button"
            onClick={() => tapKey("win")}
            className="flex h-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-sky-300 active:scale-95 active:bg-zinc-700"
          >
            ⊞ Win
          </button>
          <RepeatKey
            label="←"
            ariaLabel="Left arrow"
            onTrigger={() => send({ type: "key", key: "left", action: "tap" })}
          />
          <RepeatKey
            label="↓"
            ariaLabel="Down arrow"
            onTrigger={() => send({ type: "key", key: "down", action: "tap" })}
          />
          <RepeatKey
            label="→"
            ariaLabel="Right arrow"
            onTrigger={() => send({ type: "key", key: "right", action: "tap" })}
          />
        </div>
      </div>

      {/* Function Keys F1-F12 */}
      <div className="flex flex-col gap-1.5">
        <span className="px-1 text-xs font-medium tracking-wide text-zinc-400 uppercase">
          Function Keys
        </span>
        <div className="grid grid-cols-4 gap-2">
          {FUNCTION_KEYS.map((fnKey) => (
            <button
              key={fnKey}
              type="button"
              onClick={() => tapKey(fnKey)}
              className="flex h-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 font-mono text-sm font-medium text-zinc-200 uppercase active:scale-95 active:bg-zinc-700"
            >
              {fnKey}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
