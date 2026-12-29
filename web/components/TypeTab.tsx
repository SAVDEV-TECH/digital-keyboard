"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, ModifierKeyName } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import { diffToMessages } from "@/lib/textDiff";
import { useRepeatAction } from "@/lib/useRepeatAction";

interface TypeTabProps {
  send: (msg: ClientMessage) => boolean;
  heldModifiers: Record<ModifierKeyName, boolean>;
  onToggleModifier: (mod: ModifierKeyName) => void;
  isFullscreen: boolean;
  autoFullscreen: boolean;
  onSetFullscreen: (next: boolean) => void;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0?: { transcript?: string };
    };
  };
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

type KeySpec =
  | { kind: "char"; normal: string; shifted: string; grow?: number }
  | { kind: "special"; key: string; label: string; grow?: number; repeat?: boolean; accent?: boolean }
  | { kind: "mod"; mod: ModifierKeyName; label: string; grow?: number }
  | { kind: "shift"; label: string; grow?: number }
  | { kind: "caps"; label: string; grow?: number }
  | { kind: "backspace"; label: string; grow?: number };

const QWERTY_ROWS: KeySpec[][] = [
  [
    { kind: "special", key: "esc", label: "Esc", grow: 1.2 },
    { kind: "char", normal: "1", shifted: "!" },
    { kind: "char", normal: "2", shifted: "@" },
    { kind: "char", normal: "3", shifted: "#" },
    { kind: "char", normal: "4", shifted: "$" },
    { kind: "char", normal: "5", shifted: "%" },
    { kind: "char", normal: "6", shifted: "^" },
    { kind: "char", normal: "7", shifted: "&" },
    { kind: "char", normal: "8", shifted: "*" },
    { kind: "char", normal: "9", shifted: "(" },
    { kind: "char", normal: "0", shifted: ")" },
    { kind: "char", normal: "-", shifted: "_" },
    { kind: "char", normal: "=", shifted: "+" },
    { kind: "backspace", label: "⌫", grow: 1.5 },
  ],
  [
    { kind: "special", key: "tab", label: "Tab", grow: 1.4 },
    { kind: "char", normal: "q", shifted: "Q" },
    { kind: "char", normal: "w", shifted: "W" },
    { kind: "char", normal: "e", shifted: "E" },
    { kind: "char", normal: "r", shifted: "R" },
    { kind: "char", normal: "t", shifted: "T" },
    { kind: "char", normal: "y", shifted: "Y" },
    { kind: "char", normal: "u", shifted: "U" },
    { kind: "char", normal: "i", shifted: "I" },
    { kind: "char", normal: "o", shifted: "O" },
    { kind: "char", normal: "p", shifted: "P" },
    { kind: "char", normal: "[", shifted: "{" },
    { kind: "char", normal: "]", shifted: "}" },
  ],
  [
    { kind: "caps", label: "Caps", grow: 1.5 },
    { kind: "char", normal: "a", shifted: "A" },
    { kind: "char", normal: "s", shifted: "S" },
    { kind: "char", normal: "d", shifted: "D" },
    { kind: "char", normal: "f", shifted: "F" },
    { kind: "char", normal: "g", shifted: "G" },
    { kind: "char", normal: "h", shifted: "H" },
    { kind: "char", normal: "j", shifted: "J" },
    { kind: "char", normal: "k", shifted: "K" },
    { kind: "char", normal: "l", shifted: "L" },
    { kind: "char", normal: ";", shifted: ":" },
    { kind: "char", normal: "'", shifted: '"' },
    { kind: "special", key: "enter", label: "↵", grow: 1.6, accent: true },
  ],
  [
    { kind: "shift", label: "⇧", grow: 1.6 },
    { kind: "char", normal: "z", shifted: "Z" },
    { kind: "char", normal: "x", shifted: "X" },
    { kind: "char", normal: "c", shifted: "C" },
    { kind: "char", normal: "v", shifted: "V" },
    { kind: "char", normal: "b", shifted: "B" },
    { kind: "char", normal: "n", shifted: "N" },
    { kind: "char", normal: "m", shifted: "M" },
    { kind: "char", normal: ",", shifted: "<" },
    { kind: "char", normal: ".", shifted: ">" },
    { kind: "char", normal: "/", shifted: "?" },
    { kind: "special", key: "up", label: "↑", grow: 1.2, repeat: true },
  ],
  [
    { kind: "mod", mod: "ctrl", label: "Ctrl", grow: 1.4 },
    { kind: "mod", mod: "win", label: "Win", grow: 1.2 },
    { kind: "mod", mod: "alt", label: "Alt", grow: 1.2 },
    { kind: "special", key: "space", label: "Space", grow: 4.8 },
    { kind: "special", key: "left", label: "←", grow: 1.1, repeat: true },
    { kind: "special", key: "down", label: "↓", grow: 1.1, repeat: true },
    { kind: "special", key: "right", label: "→", grow: 1.1, repeat: true },
  ],
];

const QUICK_SYMBOLS: string[] = [
  "₦",
  "$",
  "€",
  "£",
  "¥",
  "°",
  "±",
  "×",
  "÷",
  "→",
  "←",
  "✓",
  "•",
  "—",
  "👍",
  "🎉",
  "🔥",
  "❤️",
  "😂",
  "🙏",
];

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function RepeatButton({
  label,
  ariaLabel,
  onTrigger,
  className = "",
  style,
}: {
  label: string;
  ariaLabel: string;
  onTrigger: () => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const handlers = useRepeatAction(onTrigger, 8);
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      style={style}
      {...handlers}
      className={`flex h-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-sm font-medium text-zinc-100 select-none active:scale-95 active:bg-zinc-700 ${className}`}
    >
      {label}
    </button>
  );
}

function requestBrowserFullscreen(lockLandscape = false): void {
  if (typeof document === "undefined") return;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  const lockOrient = () => {
    if (!lockLandscape || typeof screen === "undefined") return;
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    if (orient && typeof orient.lock === "function") {
      void orient.lock("landscape").catch(() => {});
    }
  };
  if (document.fullscreenElement) {
    lockOrient();
    return;
  }
  const req = el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.();
  if (req && typeof (req as Promise<void>).then === "function") {
    void (req as Promise<void>).then(lockOrient).catch(() => {});
  } else {
    lockOrient();
  }
}

function exitBrowserFullscreen(): void {
  if (typeof document === "undefined") return;
  try {
    const orient = screen?.orientation as ScreenOrientation & {
      unlock?: () => void;
    };
    if (orient && typeof orient.unlock === "function") {
      orient.unlock();
    }
  } catch {
    // Ignore orientation unlock errors
  }
  if (document.fullscreenElement && document.exitFullscreen) {
    void document.exitFullscreen().catch(() => {});
  }
}

export function TypeTab({
  send,
  heldModifiers,
  onToggleModifier,
  isFullscreen,
  autoFullscreen,
  onSetFullscreen,
}: TypeTabProps) {
  const [mode, setMode] = useState<"live" | "compose" | "qwerty">("live");
  const [liveText, setLiveText] = useState("");
  const prevLiveTextRef = useRef("");

  const [composeText, setComposeText] = useState("");
  const [sendEnterAfter, setSendEnterAfter] = useState(false);
  const [maskCompose, setMaskCompose] = useState(false);
  const [sentFeedback, setSentFeedback] = useState(false);

  const [oneShotShift, setOneShotShift] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [lastKeyPreview, setLastKeyPreview] = useState<string>("");

  const [isListening, setIsListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [interimVoice, setInterimVoice] = useState<string>("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors on unmount
      }
      recognitionRef.current = null;
    };
  }, []);

  // Auto-mutate to fullscreen when phone rotates into compact landscape while on Type tab
  useEffect(() => {
    if (!autoFullscreen || typeof window === "undefined") return;
    const mql = window.matchMedia("(orientation: landscape) and (max-height: 540px)");
    const handleOrientation = (ev: MediaQueryListEvent) => {
      if (ev.matches) {
        onSetFullscreen(true);
      }
    };
    mql.addEventListener("change", handleOrientation);
    return () => mql.removeEventListener("change", handleOrientation);
  }, [autoFullscreen, onSetFullscreen]);

  const tapKey = useCallback(
    (key: string) => {
      triggerHaptic(10);
      send({ type: "key", key, action: "tap" });
    },
    [send],
  );

  const sendSingleBackspace = useCallback(() => {
    triggerHaptic(8);
    send({ type: "backspace", count: 1 });
  }, [send]);

  const sendQuickSymbol = (sym: string) => {
    triggerHaptic(10);
    if (mode === "compose") {
      setComposeText((prev) => prev + sym);
    } else {
      send({ type: "text", value: sym });
    }
  };

  const handleQwertyChar = (normal: string, shifted: string) => {
    triggerHaptic(8);
    const isLetter = /^[a-z]$/.test(normal);
    const useUpper = isLetter ? oneShotShift !== capsLock : oneShotShift;
    const ch = useUpper ? shifted : normal;

    const activeHardwareMods = (["ctrl", "alt", "win"] as const).filter(
      (m) => heldModifiers[m],
    );
    if (activeHardwareMods.length > 0 && /^[a-z0-9]$/.test(normal)) {
      send({ type: "key", key: normal, action: "tap" });
      setLastKeyPreview(`${activeHardwareMods.map((m) => m.toUpperCase()).join("+")}+${normal.toUpperCase()}`);
    } else {
      send({ type: "text", value: ch });
      setLastKeyPreview((prev) => (prev + ch).slice(-28));
    }

    if (oneShotShift) {
      setOneShotShift(false);
    }
  };

  const toggleVoiceDictation = () => {
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
      setIsListening(false);
      setInterimVoice("");
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNotice(
        "Browser voice API unavailable here. Tap the mic on your phone keyboard, or use the HTTPS QR code.",
      );
      return;
    }

    setVoiceNotice(null);
    triggerHaptic(14);

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang =
        (typeof navigator !== "undefined" && navigator.language) || "en-US";

      rec.onresult = (ev) => {
        let interim = "";
        let finalized = "";
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const item = ev.results[i];
          const transcript = item[0]?.transcript ?? "";
          if (item.isFinal) {
            finalized += transcript;
          } else {
            interim += transcript;
          }
        }
        setInterimVoice(interim);
        if (finalized.trim()) {
          const chunk = `${finalized.trim()} `;
          if (mode === "compose") {
            setComposeText((prev) => prev + chunk);
          } else {
            send({ type: "text", value: chunk });
          }
        }
      };

      rec.onerror = (ev) => {
        setIsListening(false);
        setInterimVoice("");
        recognitionRef.current = null;
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          setVoiceNotice(
            "Microphone permission blocked (often requires HTTPS). Enable the HTTPS QR toggle on your laptop or use your phone keyboard's mic.",
          );
        } else if (ev.error !== "aborted" && ev.error !== "no-speech") {
          setVoiceNotice(`Voice dictation stopped (${ev.error ?? "error"}).`);
        }
      };

      rec.onend = () => {
        setIsListening(false);
        setInterimVoice("");
        recognitionRef.current = null;
      };

      recognitionRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
      setVoiceNotice(
        "Could not start voice dictation. Try your phone keyboard's mic or enable HTTPS on the laptop.",
      );
    }
  };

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
    triggerHaptic(8);
    prevLiveTextRef.current = "";
    setLiveText("");
  };

  const handleSendCompose = () => {
    if (!composeText) return;
    triggerHaptic(14);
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

  const handleTypingFocus = () => {
    if (autoFullscreen && !isFullscreen) {
      onSetFullscreen(true);
    }
  };

  const enterFullScreenMode = (nextMode?: "live" | "compose" | "qwerty", lockLandscape = false) => {
    triggerHaptic(10);
    if (nextMode) {
      setMode(nextMode);
    }
    onSetFullscreen(true);
    requestBrowserFullscreen(lockLandscape);
  };

  const handleExitFullscreen = () => {
    triggerHaptic(8);
    exitBrowserFullscreen();
    onSetFullscreen(false);
  };

  const selectMode = (nextMode: "live" | "compose" | "qwerty") => {
    triggerHaptic(8);
    setMode(nextMode);
    if (nextMode === "qwerty") {
      onSetFullscreen(true);
      requestBrowserFullscreen(false);
    }
  };

  return (
    <section
      aria-label="Type tab"
      className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden"
    >
      {/* Mode switcher: Live / Compose / Full Keys + Voice + Rotate/Fullscreen toggle */}
      <div className="flex shrink-0 items-center justify-between gap-1.5">
        <div
          role="radiogroup"
          aria-label="Typing mode"
          className="grid flex-1 grid-cols-3 rounded-xl border border-zinc-800 bg-zinc-900 p-0.5"
        >
          <button
            type="button"
            role="radio"
            aria-checked={mode === "live"}
            onClick={() => selectMode("live")}
            className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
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
            onClick={() => selectMode("compose")}
            className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
              mode === "compose"
                ? "bg-emerald-600 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Compose
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === "qwerty"}
            onClick={() => selectMode("qwerty")}
            className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
              mode === "qwerty"
                ? "bg-emerald-600 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            ⌨ Full
          </button>
        </div>

        <button
          type="button"
          aria-pressed={isListening}
          aria-label={isListening ? "Stop voice dictation" : "Voice dictation"}
          onClick={toggleVoiceDictation}
          className={`flex h-10 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-colors active:scale-95 ${
            isListening
              ? "border-red-500 bg-red-600 text-white animate-pulse"
              : "border-zinc-800 bg-zinc-900 text-zinc-200 active:bg-zinc-800"
          }`}
        >
          <span aria-hidden="true">{isListening ? "⏹" : "🎤"}</span>
          {!isFullscreen && <span>{isListening ? "Stop" : "Voice"}</span>}
        </button>

        {isFullscreen && (
          <button
            type="button"
            aria-label="Rotate to landscape fullscreen"
            title="Lock wide landscape fullscreen"
            onClick={() => enterFullScreenMode(undefined, true)}
            className="flex h-10 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
          >
            ↻ Wide
          </button>
        )}

        <button
          type="button"
          aria-pressed={isFullscreen}
          aria-label={isFullscreen ? "Exit fullscreen typing" : "Fullscreen typing mode"}
          onClick={() => {
            if (isFullscreen) {
              handleExitFullscreen();
            } else {
              enterFullScreenMode(undefined, false);
            }
          }}
          className={`flex h-10 shrink-0 items-center justify-center rounded-xl border px-2.5 text-xs font-semibold active:scale-95 ${
            isFullscreen
              ? "border-emerald-500/50 bg-emerald-600/20 text-emerald-200"
              : "border-zinc-800 bg-zinc-900 text-zinc-200 active:bg-zinc-800"
          }`}
        >
          {isFullscreen ? "✕ Exit" : "⛶"}
        </button>

        {mode === "live" && liveText.length > 0 && !isFullscreen && (
          <button
            type="button"
            onClick={handleResetLiveBox}
            className="h-10 shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 px-2 text-xs font-medium text-zinc-400 active:bg-zinc-800"
          >
            Clear
          </button>
        )}
      </div>

      {/* Live voice interim preview or notice */}
      {(isListening || voiceNotice) && (
        <div
          role="status"
          className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs ${
            isListening
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-amber-500/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          {isListening
            ? interimVoice
              ? `Hearing: "${interimVoice}"`
              : "Listening… speak naturally to type on your laptop."
            : voiceNotice}
        </div>
      )}

      {/* Main typing surface: Live / Compose / Full-Screen Laptop QWERTY */}
      {mode === "qwerty" ? (
        <div
          aria-label="Full-screen laptop keyboard"
          className="flex min-h-0 flex-1 flex-col gap-1.5"
        >
          {/* Compact recent-key preview strip */}
          <div className="flex shrink-0 items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs text-zinc-400">
            <span className="truncate font-mono text-zinc-200">
              {lastKeyPreview || "Full-Screen Keyboard · Tap ↻ Wide for landscape laptop keys"}
            </span>
            {lastKeyPreview && (
              <button
                type="button"
                onClick={() => setLastKeyPreview("")}
                className="ml-2 shrink-0 text-[11px] text-zinc-400 active:text-zinc-200"
              >
                Clear
              </button>
            )}
          </div>

          {/* 5 full tactile laptop keyboard rows */}
          <div className="flex min-h-0 flex-1 flex-col justify-between gap-1.5">
            {QWERTY_ROWS.map((row, rowIdx) => (
              <div key={rowIdx} className="flex min-h-0 flex-1 gap-1">
                {row.map((spec, keyIdx) => {
                  const flexStyle: React.CSSProperties = {
                    flex: `${spec.grow ?? 1} 1 0%`,
                  };

                  if (spec.kind === "char") {
                    const isLetter = /^[a-z]$/.test(spec.normal);
                    const showUpper = isLetter
                      ? oneShotShift !== capsLock
                      : oneShotShift;
                    const display = showUpper ? spec.shifted : spec.normal;
                    return (
                      <button
                        key={`${rowIdx}-${keyIdx}`}
                        type="button"
                        style={flexStyle}
                        onClick={() => handleQwertyChar(spec.normal, spec.shifted)}
                        className="flex min-h-10 min-w-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-100 select-none active:scale-95 active:bg-emerald-600 active:text-white sm:text-sm"
                      >
                        {display}
                      </button>
                    );
                  }

                  if (spec.kind === "backspace") {
                    return (
                      <RepeatButton
                        key={`${rowIdx}-${keyIdx}`}
                        label={spec.label}
                        ariaLabel="Backspace"
                        style={flexStyle}
                        onTrigger={() => {
                          sendSingleBackspace();
                          setLastKeyPreview((p) => p.slice(0, -1));
                        }}
                        className="h-auto min-h-10 min-w-0 rounded-lg text-xs"
                      />
                    );
                  }

                  if (spec.kind === "shift") {
                    return (
                      <button
                        key={`${rowIdx}-${keyIdx}`}
                        type="button"
                        aria-pressed={oneShotShift}
                        style={flexStyle}
                        onClick={() => {
                          triggerHaptic(10);
                          setOneShotShift((prev) => !prev);
                        }}
                        className={`flex min-h-10 min-w-0 items-center justify-center rounded-lg border text-xs font-semibold select-none active:scale-95 ${
                          oneShotShift
                            ? "border-emerald-400 bg-emerald-600 text-white"
                            : "border-zinc-800 bg-zinc-900 text-zinc-200"
                        }`}
                      >
                        {spec.label}
                      </button>
                    );
                  }

                  if (spec.kind === "caps") {
                    return (
                      <button
                        key={`${rowIdx}-${keyIdx}`}
                        type="button"
                        aria-pressed={capsLock}
                        style={flexStyle}
                        onClick={() => {
                          triggerHaptic(10);
                          setCapsLock((prev) => !prev);
                        }}
                        className={`flex min-h-10 min-w-0 items-center justify-center rounded-lg border text-[11px] font-semibold select-none active:scale-95 ${
                          capsLock
                            ? "border-emerald-400 bg-emerald-600 text-white"
                            : "border-zinc-800 bg-zinc-900 text-zinc-200"
                        }`}
                      >
                        {spec.label}
                      </button>
                    );
                  }

                  if (spec.kind === "mod") {
                    const active = heldModifiers[spec.mod];
                    return (
                      <button
                        key={`${rowIdx}-${keyIdx}`}
                        type="button"
                        aria-pressed={active}
                        style={flexStyle}
                        onClick={() => {
                          triggerHaptic(10);
                          onToggleModifier(spec.mod);
                        }}
                        className={`flex min-h-10 min-w-0 items-center justify-center rounded-lg border text-[11px] font-semibold select-none active:scale-95 ${
                          active
                            ? "border-emerald-400 bg-emerald-600 text-white"
                            : "border-zinc-800 bg-zinc-900 text-zinc-200"
                        }`}
                      >
                        {spec.label}
                      </button>
                    );
                  }

                  if (spec.repeat) {
                    return (
                      <RepeatButton
                        key={`${rowIdx}-${keyIdx}`}
                        label={spec.label}
                        ariaLabel={spec.key}
                        style={flexStyle}
                        onTrigger={() => tapKey(spec.key)}
                        className="h-auto min-h-10 min-w-0 rounded-lg text-xs"
                      />
                    );
                  }

                  return (
                    <button
                      key={`${rowIdx}-${keyIdx}`}
                      type="button"
                      style={flexStyle}
                      onClick={() => {
                        tapKey(spec.key);
                        if (spec.key === "space") {
                          setLastKeyPreview((p) => (p + " ").slice(-28));
                        } else if (spec.key === "enter") {
                          setLastKeyPreview("");
                        }
                      }}
                      className={`flex min-h-10 min-w-0 items-center justify-center rounded-lg border text-xs font-semibold select-none active:scale-95 ${
                        spec.accent
                          ? "border-emerald-700/60 bg-emerald-600/20 text-emerald-300 active:bg-emerald-600/40"
                          : "border-zinc-800 bg-zinc-900 text-zinc-200 active:bg-zinc-700"
                      }`}
                    >
                      {spec.label}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ) : mode === "live" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          <textarea
            aria-label="Live typing box"
            value={liveText}
            onFocus={handleTypingFocus}
            onChange={handleLiveChange}
            onKeyDown={handleLiveKeyDown}
            onBeforeInput={handleLiveBeforeInput}
            placeholder="Tap here to type live on your laptop…&#10;&#10;Auto-expands to full screen while typing, or tap Full-Screen Keyboard below for a wide laptop keyboard."
            autoCapitalize="sentences"
            autoCorrect="on"
            spellCheck
            className="min-h-0 w-full flex-1 resize-none rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 text-base leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none select-text"
          />
          {!isFullscreen && (
            <button
              type="button"
              onClick={() => enterFullScreenMode("qwerty", true)}
              className="flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-xs font-semibold text-emerald-300 active:scale-[0.98] active:bg-emerald-500/20"
            >
              <span>⛶ Open Full-Screen Laptop Keyboard</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {maskCompose ? (
            <input
              type="password"
              aria-label="Compose password box"
              value={composeText}
              onFocus={handleTypingFocus}
              onChange={(e) => setComposeText(e.target.value)}
              placeholder="Type password privately, then tap Send…"
              autoComplete="off"
              className="w-full rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none select-text"
            />
          ) : (
            <textarea
              aria-label="Compose message box"
              value={composeText}
              onFocus={handleTypingFocus}
              onChange={(e) => setComposeText(e.target.value)}
              placeholder="Type a full sentence or paragraph, then tap Send…"
              autoCapitalize="sentences"
              autoCorrect="on"
              spellCheck
              className="min-h-0 w-full flex-1 resize-none rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 text-base leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none select-text"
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
              className="h-11 rounded-xl border border-zinc-800 bg-zinc-900 text-sm font-medium text-zinc-300 active:bg-zinc-800 disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={!composeText}
              onClick={handleSendCompose}
              className="col-span-2 h-11 rounded-xl bg-emerald-600 text-sm font-semibold text-white active:scale-[0.98] active:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500"
            >
              {sentFeedback ? "Sent!" : "Send to Laptop"}
            </button>
          </div>
        </div>
      )}

      {/* Quick 1-tap currency, symbol & emoji bar */}
      <div
        aria-label="Quick symbols and currencies"
        className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto py-0.5"
      >
        {QUICK_SYMBOLS.map((sym) => (
          <button
            key={sym}
            type="button"
            onClick={() => sendQuickSymbol(sym)}
            className="flex h-8 min-w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 px-2 text-sm font-medium text-zinc-100 select-none active:scale-95 active:bg-zinc-800"
          >
            {sym}
          </button>
        ))}
      </div>

      {/* Quick key row (hidden in Full Keys mode since Full Keys already has all of them!) */}
      {mode !== "qwerty" && (
        <div className="flex shrink-0 flex-col gap-1.5">
          <div className="grid grid-cols-6 gap-1.5">
            <button
              type="button"
              onClick={() => tapKey("esc")}
              className="flex h-10 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-700"
            >
              Esc
            </button>
            <button
              type="button"
              onClick={() => tapKey("tab")}
              className="flex h-10 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-700"
            >
              Tab
            </button>
            <button
              type="button"
              aria-pressed={heldModifiers.ctrl}
              onClick={() => {
                triggerHaptic(10);
                onToggleModifier("ctrl");
              }}
              className={`flex h-10 items-center justify-center rounded-xl border text-xs font-semibold active:scale-95 ${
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
                triggerHaptic(10);
                onToggleModifier("alt");
              }}
              className={`flex h-10 items-center justify-center rounded-xl border text-xs font-semibold active:scale-95 ${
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
              className="h-10"
            />
            <button
              type="button"
              onClick={() => tapKey("enter")}
              className="flex h-10 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-600/20 text-xs font-semibold text-emerald-300 active:scale-95 active:bg-emerald-600/40"
            >
              ↵
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            <RepeatButton
              label="←"
              ariaLabel="Left arrow"
              onTrigger={() => send({ type: "key", key: "left", action: "tap" })}
              className="h-10"
            />
            <RepeatButton
              label="↓"
              ariaLabel="Down arrow"
              onTrigger={() => send({ type: "key", key: "down", action: "tap" })}
              className="h-10"
            />
            <RepeatButton
              label="↑"
              ariaLabel="Up arrow"
              onTrigger={() => send({ type: "key", key: "up", action: "tap" })}
              className="h-10"
            />
            <RepeatButton
              label="→"
              ariaLabel="Right arrow"
              onTrigger={() => send({ type: "key", key: "right", action: "tap" })}
              className="h-10"
            />
          </div>
        </div>
      )}
    </section>
  );
}
