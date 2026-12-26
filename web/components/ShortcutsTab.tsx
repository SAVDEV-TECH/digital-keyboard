"use client";

import { useState } from "react";
import type { ClientMessage } from "@/lib/protocol";

interface ShortcutsTabProps {
  send: (msg: ClientMessage) => boolean;
}

interface ShortcutDef {
  id: string;
  label: string;
  combo: string;
  keys: string[];
  accent?: "default" | "danger" | "primary";
}

const SHORTCUTS: ShortcutDef[] = [
  { id: "copy", label: "Copy", combo: "Ctrl + C", keys: ["ctrl", "c"] },
  { id: "paste", label: "Paste", combo: "Ctrl + V", keys: ["ctrl", "v"] },
  { id: "cut", label: "Cut", combo: "Ctrl + X", keys: ["ctrl", "x"] },
  { id: "undo", label: "Undo", combo: "Ctrl + Z", keys: ["ctrl", "z"] },
  { id: "redo", label: "Redo", combo: "Ctrl + Y", keys: ["ctrl", "y"] },
  { id: "save", label: "Save", combo: "Ctrl + S", keys: ["ctrl", "s"], accent: "primary" },
  { id: "select-all", label: "Select All", combo: "Ctrl + A", keys: ["ctrl", "a"] },
  { id: "find", label: "Find", combo: "Ctrl + F", keys: ["ctrl", "f"] },
  { id: "alt-tab", label: "Alt + Tab", combo: "Switch App", keys: ["alt", "tab"] },
  { id: "task-view", label: "Task View", combo: "Win + Tab", keys: ["win", "tab"] },
  { id: "show-desktop", label: "Show Desktop", combo: "Win + D", keys: ["win", "d"] },
  { id: "lock", label: "Lock Screen", combo: "Win + L", keys: ["win", "l"], accent: "danger" },
];

function vibrate(ms = 14) {
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

export function ShortcutsTab({ send }: ShortcutsTabProps) {
  const [lastTriggered, setLastTriggered] = useState<string | null>(null);

  const triggerShortcut = (shortcut: ShortcutDef) => {
    vibrate(14);
    send({ type: "shortcut", keys: shortcut.keys });
    setLastTriggered(shortcut.id);
    window.setTimeout(() => {
      setLastTriggered((curr) => (curr === shortcut.id ? null : curr));
    }, 220);
  };

  return (
    <section
      aria-label="Shortcuts tab"
      className="grid grid-cols-2 gap-2.5 pb-2"
    >
      {SHORTCUTS.map((sc) => {
        const isFlashing = lastTriggered === sc.id;
        const tone =
          sc.accent === "danger"
            ? "border-red-900/60 bg-red-950/30 text-red-200 active:bg-red-900/40"
            : sc.accent === "primary"
              ? "border-emerald-800/60 bg-emerald-950/30 text-emerald-100 active:bg-emerald-900/40"
              : "border-zinc-800 bg-zinc-900 text-zinc-100 active:bg-zinc-800";

        return (
          <button
            key={sc.id}
            type="button"
            onClick={() => triggerShortcut(sc)}
            className={`flex min-h-18 flex-col items-start justify-center rounded-2xl border px-4 py-3 text-left transition-transform active:scale-95 ${tone} ${
              isFlashing ? "ring-2 ring-emerald-400/70" : ""
            }`}
          >
            <span className="text-base font-semibold leading-tight">
              {sc.label}
            </span>
            <span className="mt-1 font-mono text-xs text-zinc-400">
              {sc.combo}
            </span>
          </button>
        );
      })}
    </section>
  );
}
