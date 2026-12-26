"use client";

import { useCallback, useRef, useState } from "react";
import type { ClientMessage, ModifierKeyName } from "@/lib/protocol";
import { diffToMessages } from "@/lib/textDiff";
import { useRepeatAction } from "@/lib/useRepeatAction";

interface TypeTabProps {
  send: (msg: ClientMessage) => boolean;
  heldModifiers: Record<ModifierKeyName, boolean>;
  onToggleModifier: (mod: ModifierKeyName) => void;
}

function vibrate(ms = 10) {
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

function RepeatButton({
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
  const handlers = useRepeatAction(onTrigger, 8);
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      {...handlers}
      className={`flex h-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-sm font-medium text-zinc-100 select-none active:scale-95 active:bg-zinc-700 ${className}`}
    >
      {label}
    </button>
  );
}

export function TypeTab({
  send,
  heldModifiers,
  onToggleModifier,
}: TypeTabProps) {
  const [mode, setMode] = useState<"live" | "compose">("live");
  const [liveText, setLiveText] = useState("");
  const prevLiveTextRef = useRef("");

  const [composeText, setComposeText] = useState("");
  const [sendEnterAfter, setSendEnterAfter] = useState(false);
  const [maskCompose, setMaskCompose] = useState(false);
  const [sentFeedback, setSentFeedback] = useState(false);

  const tapKey = useCallback(
    (key: string) => {
      vibrate(10);
      send({ type: "key", key, action: "tap" });
    },
    [send],
  );

  const sendSingleBackspace = useCallback(() => {
    send({ type: "backspace", count: 1 });
  }, [send]);

  const handleLiveChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = e.target.value;
    const messages = diffToMessages(prevLiveTextRef.current, nextValue);
    for (const msg of messages) {
      send(msg);
    }

    if (nextValue.endsWith("\n")) {
      prevLiveTextRef.current = "";
      setLiveText("");
    } else {
      prevLiveTextRef.current = nextValue;
      setLiveText(nextValue);
    }
  };

  const handleLiveKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Backspace" && liveText.length === 0) {
      e.preventDefault();
      send({ type: "backspace", count: 1 });
      return;
    }
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send({ type: "key", key: "enter", action: "tap" });
      prevLiveTextRef.current = "";
      setLiveText("");
    }
  };

  const handleLiveBeforeInput = (
    e: React.FormEvent<HTMLTextAreaElement>,
  ) => {
    const native = e.nativeEvent as InputEvent;
    if (native.inputType === "deleteContentBackward" && liveText.length === 0) {
      e.preventDefault();
      send({ type: "backspace", count: 1 });
    }
  };

  const handleResetLiveBox = () => {
    vibrate(8);
    prevLiveTextRef.current = "";
    setLiveText("");
  };

  const handleSendCompose = () => {
    if (!composeText) return;
    vibrate(14);
    const messages = diffToMessages("", composeText);
    for (const msg of messages) {
      send(msg);
    }
    if (sendEnterAfter) {
      send({ type: "key", key: "enter", action: "tap" });
    }
    setComposeText("");
    setSentFeedback(true);
    window.setTimeout(() => setSentFeedback(false), 900);
  };

  return (
    <section
      aria-label="Type tab"
      className="flex h-full flex-col gap-2.5 overflow-hidden"
    >
      {/* Mode switcher: Live vs Compose */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div
          role="radiogroup"
          aria-label="Typing mode"
          className="grid flex-1 grid-cols-2 rounded-xl border border-zinc-800 bg-zinc-900 p-1"
        >
          <button
            type="button"
            role="radio"
            aria-checked={mode === "live"}
            onClick={() => {
              vibrate(8);
              setMode("live");
            }}
            className={`h-9 rounded-lg text-sm font-medium transition-colors ${
              mode === "live"
                ? "bg-emerald-600 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Live
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === "compose"}
            onClick={() => {
              vibrate(8);
              setMode("compose");
            }}
            className={`h-9 rounded-lg text-sm font-medium transition-colors ${
              mode === "compose"
                ? "bg-emerald-600 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Compose
          </button>
        </div>

        {mode === "live" && liveText.length > 0 && (
          <button
            type="button"
            onClick={handleResetLiveBox}
            className="h-11 shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-400 active:bg-zinc-800"
          >
            Clear box
          </button>
        )}
      </div>

      {/* Main typing box */}
      {mode === "live" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <textarea
            aria-label="Live typing box"
            value={liveText}
            onChange={handleLiveChange}
            onKeyDown={handleLiveKeyDown}
            onBeforeInput={handleLiveBeforeInput}
            placeholder="Tap here to type live on your laptop…&#10;&#10;Autocorrect, swipe typing, emoji, and ₦ are synced automatically."
            autoCapitalize="sentences"
            autoCorrect="on"
            spellCheck
            className="min-h-0 w-full flex-1 resize-none rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 text-base leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none select-text"
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {maskCompose ? (
            <input
              type="password"
              aria-label="Compose password box"
              value={composeText}
              onChange={(e) => setComposeText(e.target.value)}
              placeholder="Type password privately, then tap Send…"
              autoComplete="off"
              className="w-full rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none select-text"
            />
          ) : (
            <textarea
              aria-label="Compose message box"
              value={composeText}
              onChange={(e) => setComposeText(e.target.value)}
              placeholder="Type a full sentence or paragraph, then tap Send…"
              autoCapitalize="sentences"
              autoCorrect="on"
              spellCheck
              className="min-h-0 w-full flex-1 resize-none rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4 text-base leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none select-text"
            />
          )}

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={sendEnterAfter}
                onChange={(e) => setSendEnterAfter(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
              />
              Press Enter after sending
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={maskCompose}
                onChange={(e) => setMaskCompose(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
              />
              Hide text (password)
            </label>
          </div>

          <div className="grid shrink-0 grid-cols-3 gap-2">
            <button
              type="button"
              disabled={!composeText}
              onClick={() => setComposeText("")}
              className="h-12 rounded-xl border border-zinc-800 bg-zinc-900 text-sm font-medium text-zinc-300 active:bg-zinc-800 disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={!composeText}
              onClick={handleSendCompose}
              className="col-span-2 h-12 rounded-xl bg-emerald-600 text-sm font-semibold text-white active:scale-[0.98] active:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500"
            >
              {sentFeedback ? "Sent!" : "Send to Laptop"}
            </button>
          </div>
        </div>
      )}

      {/* Quick key row above keyboard: Esc, Tab, Ctrl, Alt, Backspace, Enter + Arrows */}
      <div className="flex shrink-0 flex-col gap-1.5">
        <div className="grid grid-cols-6 gap-1.5">
          <button
            type="button"
            onClick={() => tapKey("esc")}
            className="flex h-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-700"
          >
            Esc
          </button>
          <button
            type="button"
            onClick={() => tapKey("tab")}
            className="flex h-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-700"
          >
            Tab
          </button>
          <button
            type="button"
            aria-pressed={heldModifiers.ctrl}
            onClick={() => {
              vibrate(10);
              onToggleModifier("ctrl");
            }}
            className={`flex h-11 items-center justify-center rounded-xl border text-xs font-semibold active:scale-95 ${
              heldModifiers.ctrl
                ? "border-emerald-400 bg-emerald-600 text-white"
                : "border-zinc-800 bg-zinc-900 text-zinc-200"
            }`}
          >
            Ctrl
          </button>
          <button
            type="button"
            aria-pressed={heldModifiers.alt}
            onClick={() => {
              vibrate(10);
              onToggleModifier("alt");
            }}
            className={`flex h-11 items-center justify-center rounded-xl border text-xs font-semibold active:scale-95 ${
              heldModifiers.alt
                ? "border-emerald-400 bg-emerald-600 text-white"
                : "border-zinc-800 bg-zinc-900 text-zinc-200"
            }`}
          >
            Alt
          </button>
          <RepeatButton
            label="⌫"
            ariaLabel="Backspace"
            onTrigger={sendSingleBackspace}
          />
          <button
            type="button"
            onClick={() => tapKey("enter")}
            className="flex h-11 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-600/20 text-xs font-semibold text-emerald-300 active:scale-95 active:bg-emerald-600/40"
          >
            ↵
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          <RepeatButton
            label="←"
            ariaLabel="Left arrow"
            onTrigger={() => send({ type: "key", key: "left", action: "tap" })}
          />
          <RepeatButton
            label="↓"
            ariaLabel="Down arrow"
            onTrigger={() => send({ type: "key", key: "down", action: "tap" })}
          />
          <RepeatButton
            label="↑"
            ariaLabel="Up arrow"
            onTrigger={() => send({ type: "key", key: "up", action: "tap" })}
          />
          <RepeatButton
            label="→"
            ariaLabel="Right arrow"
            onTrigger={() => send({ type: "key", key: "right", action: "tap" })}
          />
        </div>
      </div>
    </section>
  );
}
