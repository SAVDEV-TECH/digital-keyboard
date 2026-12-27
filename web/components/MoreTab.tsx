"use client";

import { useState } from "react";
import { ClipboardPanel } from "@/components/ClipboardPanel";
import { MacrosPanel } from "@/components/MacrosPanel";
import { MediaPanel } from "@/components/MediaPanel";
import { PresentationPanel } from "@/components/PresentationPanel";
import type { ClientMessage } from "@/lib/protocol";
import type { ClipboardSyncFeedback } from "@/lib/socket";

export type MoreSection = "media" | "macros" | "clipboard" | "present";

interface MoreTabProps {
  send: (msg: ClientMessage) => boolean;
  laptopClipboard: string | null;
  clipboardUpdatedAt: number | null;
  clipboardFeedback: ClipboardSyncFeedback | null;
}

const SECTIONS: { id: MoreSection; label: string }[] = [
  { id: "media", label: "Media" },
  { id: "macros", label: "Macros" },
  { id: "clipboard", label: "Clipboard" },
  { id: "present", label: "Slides" },
];

export function MoreTab({
  send,
  laptopClipboard,
  clipboardUpdatedAt,
  clipboardFeedback,
}: MoreTabProps) {
  const [section, setSection] = useState<MoreSection>("media");

  return (
    <section aria-label="More tools tab" className="flex flex-col gap-3 pb-2">
      {/* Sub-navigation pill bar */}
      <div
        role="tablist"
        aria-label="More tool sections"
        className="grid grid-cols-4 gap-1 rounded-2xl border border-zinc-800 bg-zinc-900 p-1"
      >
        {SECTIONS.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(item.id)}
              className={`min-h-10 rounded-xl px-1 text-xs font-semibold transition-colors ${
                active
                  ? "bg-zinc-800 text-white shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {section === "media" && <MediaPanel send={send} />}
      {section === "macros" && <MacrosPanel send={send} />}
      {section === "clipboard" && (
        <ClipboardPanel
          send={send}
          laptopClipboard={laptopClipboard}
          clipboardUpdatedAt={clipboardUpdatedAt}
          clipboardFeedback={clipboardFeedback}
        />
      )}
      {section === "present" && <PresentationPanel send={send} />}
    </section>
  );
}
