"use client";

import { useState } from "react";
import type { ConnectionStatus } from "@/lib/socket";

interface PinGateProps {
  status: ConnectionStatus;
  authError: string | null;
  attemptsLeft: number | null;
  retryAfter: number;
  notice: string | null;
  isAuthenticating: boolean;
  onSubmitPin: (pin: string) => void;
  onReconnect: () => void;
}

const KEYPAD_ROWS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  ["clear", "0", "back"],
] as const;

export function PinGate({
  status,
  authError,
  attemptsLeft,
  retryAfter,
  notice,
  isAuthenticating,
  onSubmitPin,
  onReconnect,
}: PinGateProps) {
  const [pin, setPin] = useState("");
  const isLocked = retryAfter > 0;
  const isDisconnected = status === "disconnected" || status === "reconnecting";

  const appendDigit = (digit: string) => {
    if (isLocked || isAuthenticating) return;
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(8);
    }
    setPin((prev) => {
      if (prev.length >= 6) return prev;
      const next = prev + digit;
      if (next.length === 6) {
        onSubmitPin(next);
      }
      return next;
    });
  };

  const handleBackspace = () => {
    if (isLocked || isAuthenticating) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (isLocked || isAuthenticating) return;
    setPin("");
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLocked && pin.length === 6) {
      onSubmitPin(pin);
    }
  };

  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col justify-between overflow-y-auto bg-zinc-950 px-5 pt-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-zinc-100">
      <div className="flex flex-col items-center text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-2xl text-emerald-400">
          ⌨
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-white">
          Pair with Laptop
        </h1>
        <p className="mt-1.5 max-w-xs text-sm text-zinc-400">
          Enter the 6-digit PIN shown in the Digital Keyboard window on your laptop.
        </p>

        {/* Connection banner */}
        {status === "reconnecting" && (
          <div className="mt-4 w-full rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
            Reconnecting to laptop agent...
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="mt-4 w-full rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200"
          >
            {notice}
          </div>
        )}

        {authError && (
          <div
            role="alert"
            className="mt-4 w-full rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300"
          >
            <p>{authError}</p>
            {isLocked ? (
              <p className="mt-1 font-mono font-semibold text-red-200">
                Try again in {retryAfter}s
              </p>
            ) : attemptsLeft !== null ? (
              <p className="mt-1 text-red-200/90">
                {attemptsLeft} {attemptsLeft === 1 ? "attempt" : "attempts"} remaining
              </p>
            ) : null}
          </div>
        )}

        {/* 6-digit PIN display + hidden accessible input */}
        <form onSubmit={handleFormSubmit} className="mt-6 w-full">
          <div className="grid grid-cols-6 gap-2">
            {Array.from({ length: 6 }).map((_, idx) => {
              const char = pin[idx] ?? "";
              const isCurrent = idx === pin.length && !isLocked;
              return (
                <div
                  key={idx}
                  className={`flex h-14 items-center justify-center rounded-xl border font-mono text-2xl font-bold transition-colors ${
                    char
                      ? "border-emerald-500/70 bg-zinc-900 text-white"
                      : isCurrent
                        ? "border-zinc-500 bg-zinc-900/80 text-zinc-500"
                        : "border-zinc-800 bg-zinc-900/50 text-zinc-600"
                  }`}
                >
                  {char}
                </div>
              );
            })}
          </div>

          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="6-digit pairing PIN"
            maxLength={6}
            value={pin}
            disabled={isLocked || isAuthenticating}
            onChange={(e) => {
              const cleaned = e.target.value.replace(/\D/g, "").slice(0, 6);
              setPin(cleaned);
              if (cleaned.length === 6) {
                onSubmitPin(cleaned);
              }
            }}
            className="sr-only"
          />
        </form>
      </div>

      {/* Large thumb-friendly numeric keypad */}
      <div className="mt-6 flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-2.5">
          {KEYPAD_ROWS.flat().map((key) => {
            if (key === "clear") {
              return (
                <button
                  key="clear"
                  type="button"
                  disabled={isLocked || isAuthenticating || pin.length === 0}
                  onClick={handleClear}
                  className="flex h-14 items-center justify-center rounded-2xl bg-zinc-900 text-sm font-medium text-zinc-400 active:scale-95 active:bg-zinc-800 disabled:opacity-40"
                >
                  Clear
                </button>
              );
            }
            if (key === "back") {
              return (
                <button
                  key="back"
                  type="button"
                  aria-label="Backspace"
                  disabled={isLocked || isAuthenticating || pin.length === 0}
                  onClick={handleBackspace}
                  className="flex h-14 items-center justify-center rounded-2xl bg-zinc-900 text-lg font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800 disabled:opacity-40"
                >
                  ⌫
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                disabled={isLocked || isAuthenticating}
                onClick={() => appendDigit(key)}
                className="flex h-14 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-2xl font-semibold text-white active:scale-95 active:bg-zinc-800 disabled:opacity-40"
              >
                {key}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={isLocked || isAuthenticating || pin.length !== 6}
          onClick={() => onSubmitPin(pin)}
          className="h-13 w-full rounded-2xl bg-emerald-600 text-base font-semibold text-white transition-colors active:scale-[0.98] active:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500"
        >
          {isAuthenticating
            ? "Connecting..."
            : isLocked
              ? `Locked (${retryAfter}s)`
              : "Connect"}
        </button>

        {isDisconnected && (
          <button
            type="button"
            onClick={onReconnect}
            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-900 text-sm font-medium text-zinc-300 active:bg-zinc-800"
          >
            Retry connection
          </button>
        )}
      </div>
    </div>
  );
}
