"use client";

import type { ClientMessage } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import { useRepeatAction } from "@/lib/useRepeatAction";

interface NumpadPanelProps {
  send: (msg: ClientMessage) => boolean;
}

export function NumpadPanel({ send }: NumpadPanelProps) {
  const sendText = (value: string) => {
    triggerHaptic(10);
    send({ type: "text", value });
  };

  const sendKey = (key: string) => {
    triggerHaptic(10);
    send({ type: "key", key, action: "tap" });
  };

  const backspaceRepeat = useRepeatAction(() => {
    triggerHaptic(8);
    send({ type: "backspace", count: 1 });
  });

  const numBtn =
    "flex h-14 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-xl font-semibold text-zinc-100 select-none active:scale-95 active:bg-zinc-800";
  const opBtn =
    "flex h-14 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/70 text-lg font-semibold text-emerald-300 select-none active:scale-95 active:bg-zinc-800";
  const utilBtn =
    "flex h-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 select-none active:scale-95 active:bg-zinc-800";

  return (
    <div className="flex flex-col gap-2.5">
      {/* Spreadsheet & math helper row */}
      <div className="grid grid-cols-5 gap-1.5">
        <button
          type="button"
          onClick={() => sendKey("esc")}
          className={utilBtn}
        >
          Esc
        </button>
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            send({ type: "shortcut", keys: ["shift", "tab"] });
          }}
          className={utilBtn}
        >
          ⇤ Tab
        </button>
        <button
          type="button"
          onClick={() => sendKey("tab")}
          className={utilBtn}
        >
          Tab ⇥
        </button>
        <button
          type="button"
          onClick={() => sendText("(")}
          className={utilBtn}
        >
          (
        </button>
        <button
          type="button"
          onClick={() => sendText(")")}
          className={utilBtn}
        >
          )
        </button>
      </div>

      {/* Main 4-column calculator / numpad grid */}
      <div className="grid grid-cols-4 gap-2">
        <button type="button" onClick={() => sendText("7")} className={numBtn}>
          7
        </button>
        <button type="button" onClick={() => sendText("8")} className={numBtn}>
          8
        </button>
        <button type="button" onClick={() => sendText("9")} className={numBtn}>
          9
        </button>
        <button
          type="button"
          aria-label="Divide"
          onClick={() => sendText("/")}
          className={opBtn}
        >
          ÷
        </button>

        <button type="button" onClick={() => sendText("4")} className={numBtn}>
          4
        </button>
        <button type="button" onClick={() => sendText("5")} className={numBtn}>
          5
        </button>
        <button type="button" onClick={() => sendText("6")} className={numBtn}>
          6
        </button>
        <button
          type="button"
          aria-label="Multiply"
          onClick={() => sendText("*")}
          className={opBtn}
        >
          ×
        </button>

        <button type="button" onClick={() => sendText("1")} className={numBtn}>
          1
        </button>
        <button type="button" onClick={() => sendText("2")} className={numBtn}>
          2
        </button>
        <button type="button" onClick={() => sendText("3")} className={numBtn}>
          3
        </button>
        <button
          type="button"
          aria-label="Minus"
          onClick={() => sendText("-")}
          className={opBtn}
        >
          −
        </button>

        <button type="button" onClick={() => sendText("0")} className={numBtn}>
          0
        </button>
        <button type="button" onClick={() => sendText("00")} className={numBtn}>
          00
        </button>
        <button type="button" onClick={() => sendText(".")} className={numBtn}>
          .
        </button>
        <button
          type="button"
          aria-label="Plus"
          onClick={() => sendText("+")}
          className={opBtn}
        >
          +
        </button>
      </div>

      {/* Bottom row: =, Backspace (repeatable), Enter */}
      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          aria-label="Equals"
          onClick={() => sendText("=")}
          className={opBtn}
        >
          =
        </button>
        <button
          type="button"
          aria-label="Backspace"
          {...backspaceRepeat}
          className="flex h-14 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-lg font-semibold text-zinc-200 select-none active:scale-95 active:bg-zinc-800"
        >
          ⌫
        </button>
        <button
          type="button"
          onClick={() => sendKey("enter")}
          className="col-span-2 flex h-14 items-center justify-center rounded-2xl bg-emerald-600 text-base font-semibold text-white select-none active:scale-[0.98] active:bg-emerald-500"
        >
          Enter ↵
        </button>
      </div>
    </div>
  );
}
