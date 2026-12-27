"use client";

import { useRef, useState } from "react";
import type { ClientMessage } from "@/lib/protocol";
import type { ClipboardSyncFeedback } from "@/lib/socket";

interface ClipboardPanelProps {
  send: (msg: ClientMessage) => boolean;
  laptopClipboard: string | null;
  clipboardUpdatedAt: number | null;
  clipboardFeedback: ClipboardSyncFeedback | null;
}

function vibrate(ms = 10) {
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    navigator.vibrate(ms);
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
  const laptopPreviewRef = useRef<HTMLTextAreaElement | null>(null);

  const showTempNotice = (msg: string) => {
    setLocalNotice(msg);
    window.setTimeout(() => {
      setLocalNotice((curr) => (curr === msg ? null : curr));
    }, 3000);
  };

  const handleSendToLaptop = (andPaste: boolean) => {
    if (!phoneText) {
      showTempNotice("Type or paste some text first.");
      return;
    }
    vibrate(12);
    const ok = send({ type: "clipboard_set", value: phoneText });
    if (ok && andPaste) {
      window.setTimeout(() => {
        send({ type: "shortcut", keys: ["ctrl", "v"] });
      }, 60);
      showTempNotice("Sent to laptop clipboard and pasted (Ctrl+V).");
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
    vibrate(10);
    send({ type: "clipboard_get" });
  };

  const handleCopyLaptopText = async () => {
    if (!laptopClipboard) {
      return;
    }
    vibrate(10);

    // 1. Try modern Clipboard API (works on localhost / HTTPS)
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(laptopClipboard);
        showTempNotice("Copied to phone clipboard.");
        return;
      } catch {
        // Fall through to execCommand fallback for plain HTTP LAN URLs
      }
    }

    // 2. Fallback: select the preview textarea and invoke execCommand("copy")
    const el = laptopPreviewRef.current;
    if (el) {
      el.focus();
      el.select();
      el.setSelectionRange(0, el.value.length);
      try {
        const copied = document.execCommand("copy");
        if (copied) {
          showTempNotice("Copied to phone clipboard.");
          return;
        }
      } catch {
        // Fall through to manual copy instruction
      }
    }
    showTempNotice("Text selected — tap Copy on your phone menu.");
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
            onClick={() => handleSendToLaptop(false)}
            className="h-11 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white active:scale-[0.98] active:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            Copy to Laptop
          </button>
          <button
            type="button"
            disabled={!phoneText}
            onClick={() => handleSendToLaptop(true)}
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
          rows={4}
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
          <button
            type="button"
            disabled={!laptopClipboard}
            onClick={handleCopyLaptopText}
            className="rounded-xl border border-zinc-700 bg-zinc-800 px-3.5 py-2 text-xs font-semibold text-white active:scale-95 active:bg-zinc-700 disabled:opacity-40"
          >
            Copy on Phone
          </button>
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
    </div>
  );
}
