"use client";

import { useRef, useState } from "react";
import type { ClientMessage } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import type { ClipboardSyncFeedback } from "@/lib/socket";

interface ClipboardPanelProps {
  send: (msg: ClientMessage) => boolean;
  laptopClipboard: string | null;
  clipboardUpdatedAt: number | null;
  clipboardFeedback: ClipboardSyncFeedback | null;
}

interface ClipboardHistoryItem {
  id: string;
  text: string;
  direction: "sent" | "fetched";
  at: number;
}

const CLIPBOARD_HISTORY_KEY = "digital_keyboard_clipboard_history_v1";
const MAX_HISTORY_ITEMS = 15;

function loadClipboardHistory(): ClipboardHistoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CLIPBOARD_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is ClipboardHistoryItem =>
          x &&
          typeof x.id === "string" &&
          typeof x.text === "string" &&
          (x.direction === "sent" || x.direction === "fetched") &&
          typeof x.at === "number",
      )
      .slice(0, MAX_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function saveClipboardHistory(items: ClipboardHistoryItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      CLIPBOARD_HISTORY_KEY,
      JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)),
    );
  } catch {
    // Ignore storage errors
  }
}

export function ClipboardPanel({
  send,
  laptopClipboard,
  clipboardUpdatedAt,
  clipboardFeedback,
}: ClipboardPanelProps) {
  const [phoneText, setPhoneText] = useState<string>("");
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<ClipboardHistoryItem[]>(() =>
    loadClipboardHistory(),
  );
  const laptopPreviewRef = useRef<HTMLTextAreaElement | null>(null);

  const pushHistory = (text: string, direction: "sent" | "fetched") => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setHistory((prev) => {
      const deduped = prev.filter((item) => item.text !== text);
      const next: ClipboardHistoryItem[] = [
        {
          id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          text: text.slice(0, 5000),
          direction,
          at: Date.now(),
        },
        ...deduped,
      ].slice(0, MAX_HISTORY_ITEMS);
      saveClipboardHistory(next);
      return next;
    });
  };

  const showTempNotice = (msg: string) => {
    setLocalNotice(msg);
    window.setTimeout(() => {
      setLocalNotice((curr) => (curr === msg ? null : curr));
    }, 3000);
  };

  const sendTextToLaptop = (value: string, andPaste: boolean) => {
    if (!value) {
      showTempNotice("Type or paste some text first.");
      return;
    }
    triggerHaptic(12);
    const ok = send({ type: "clipboard_set", value });
    if (ok) {
      pushHistory(value, "sent");
      if (andPaste) {
        window.setTimeout(() => {
          send({ type: "shortcut", keys: ["ctrl", "v"] });
        }, 60);
        showTempNotice("Sent to laptop clipboard and pasted (Ctrl+V).");
      }
    }
  };

  const handleReadPhoneClipboard = async () => {
    if (typeof navigator === "undefined" || !navigator.clipboard?.readText) {
      showTempNotice(
        "Browser blocked auto-paste on HTTP. Tap the box and paste manually.",
      );
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setPhoneText(text);
        showTempNotice("Pasted from phone clipboard.");
      } else {
        showTempNotice("Phone clipboard is empty.");
      }
    } catch {
      showTempNotice(
        "Browser blocked auto-paste on HTTP. Tap the box and paste manually.",
      );
    }
  };

  const handleFetchLaptop = () => {
    triggerHaptic(10);
    send({ type: "clipboard_get" });
  };

  const copyTextOnPhone = async (text: string) => {
    if (!text) return;
    triggerHaptic(10);
    pushHistory(text, "fetched");

    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        showTempNotice("Copied to phone clipboard.");
        return;
      } catch {
        // Fall through to execCommand fallback for plain HTTP LAN URLs
      }
    }

    const el = laptopPreviewRef.current;
    if (el && el.value === text) {
      el.focus();
      el.select();
      el.setSelectionRange(0, el.value.length);
      try {
        if (document.execCommand("copy")) {
          showTempNotice("Copied to phone clipboard.");
          return;
        }
      } catch {
        // Fall through
      }
    }

    // Fallback temporary textarea for history items
    try {
      const tmp = document.createElement("textarea");
      tmp.value = text;
      tmp.style.position = "fixed";
      tmp.style.opacity = "0";
      document.body.appendChild(tmp);
      tmp.focus();
      tmp.select();
      const copied = document.execCommand("copy");
      tmp.remove();
      if (copied) {
        showTempNotice("Copied to phone clipboard.");
        return;
      }
    } catch {
      // Ignore
    }
    showTempNotice("Text selected — tap Copy on your phone menu.");
  };

  const clearHistory = () => {
    triggerHaptic(10);
    setHistory([]);
    saveClipboardHistory([]);
    showTempNotice("Cleared clipboard history.");
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Phone -> Laptop */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">
            Phone → Laptop
          </span>
          <button
            type="button"
            onClick={handleReadPhoneClipboard}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300 active:bg-zinc-800"
          >
            Paste from Phone
          </button>
        </div>

        <textarea
          rows={3}
          placeholder="Paste or type text to copy onto your laptop..."
          value={phoneText}
          onChange={(e) => setPhoneText(e.target.value)}
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!phoneText}
            onClick={() => sendTextToLaptop(phoneText, false)}
            className="h-11 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white active:scale-[0.98] active:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            Copy to Laptop
          </button>
          <button
            type="button"
            disabled={!phoneText}
            onClick={() => sendTextToLaptop(phoneText, true)}
            className="h-11 rounded-xl border border-emerald-700/60 bg-emerald-950/40 px-3 text-xs font-semibold text-emerald-200 active:scale-[0.98] active:bg-emerald-900/40 disabled:border-zinc-800 disabled:bg-zinc-900 disabled:text-zinc-600"
          >
            Copy &amp; Paste (Ctrl+V)
          </button>
        </div>

        {clipboardFeedback && (
          <p
            role="status"
            className={`text-xs ${
              clipboardFeedback.ok ? "text-emerald-400" : "text-amber-300"
            }`}
          >
            {clipboardFeedback.message}
          </p>
        )}
      </div>

      {/* Laptop -> Phone */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">
            Laptop → Phone
          </span>
          <button
            type="button"
            onClick={handleFetchLaptop}
            className="rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white active:scale-95 active:bg-sky-500"
          >
            Fetch from Laptop
          </button>
        </div>

        <textarea
          ref={laptopPreviewRef}
          readOnly
          rows={3}
          aria-label="Laptop clipboard content"
          placeholder="Tap 'Fetch from Laptop' to pull whatever is copied on your laptop."
          value={laptopClipboard ?? ""}
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-zinc-200 placeholder:font-sans placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
        />

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-zinc-500">
            {clipboardUpdatedAt
              ? laptopClipboard
                ? `${laptopClipboard.length} chars fetched`
                : "Laptop clipboard is empty"
              : "Not fetched yet"}
          </span>
          <div className="flex gap-1.5">
            {laptopClipboard && (
              <button
                type="button"
                onClick={() => {
                  pushHistory(laptopClipboard, "fetched");
                  showTempNotice("Saved to clipboard history.");
                }}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs font-medium text-zinc-300"
              >
                Save
              </button>
            )}
            <button
              type="button"
              disabled={!laptopClipboard}
              onClick={() => void copyTextOnPhone(laptopClipboard ?? "")}
              className="rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-white active:scale-95 active:bg-zinc-700 disabled:opacity-40"
            >
              Copy on Phone
            </button>
          </div>
        </div>
      </div>

      {localNotice && (
        <p
          role="status"
          className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-center text-xs text-zinc-300"
        >
          {localNotice}
        </p>
      )}

      {/* Persistent Clipboard History (Last 15) */}
      <div className="flex flex-col gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
            Clipboard History ({history.length}/15)
          </span>
          {history.length > 0 && (
            <button
              type="button"
              onClick={clearHistory}
              className="text-[11px] font-medium text-zinc-400 hover:text-zinc-200"
            >
              Clear
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-zinc-500">
            Recent snippets you send or copy are saved here for 1-tap reuse.
          </p>
        ) : (
          <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
            {history.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <span className="mr-1.5 font-mono text-[10px] text-emerald-400">
                    {item.direction === "sent" ? "↑" : "↓"}
                  </span>
                  <span className="line-clamp-2 break-all text-zinc-200">
                    {item.text}
                  </span>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => sendTextToLaptop(item.text, true)}
                    className="rounded-lg bg-emerald-600/20 px-2 py-1 text-[10px] font-semibold text-emerald-300"
                  >
                    Paste PC
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyTextOnPhone(item.text)}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[10px] font-semibold text-zinc-300"
                  >
                    Copy
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
