"use client";

import { useState } from "react";
import { ClipboardPanel } from "@/components/ClipboardPanel";
import { FilesPanel } from "@/components/FilesPanel";
import { MacrosPanel } from "@/components/MacrosPanel";
import { MediaPanel } from "@/components/MediaPanel";
import { NumpadPanel } from "@/components/NumpadPanel";
import { PresentationPanel } from "@/components/PresentationPanel";
import { SettingsPanel } from "@/components/SettingsPanel";
import { SystemPanel } from "@/components/SystemPanel";
import type { ClientMessage } from "@/lib/protocol";
import type { AppSettings } from "@/lib/settings";
import type { ClipboardSyncFeedback, SystemFeedback } from "@/lib/socket";

export type MoreSection =
  | "media"
  | "numpad"
  | "files"
  | "clipboard"
  | "macros"
  | "present"
  | "system"
  | "settings";

interface MoreTabProps {
  send: (msg: ClientMessage) => boolean;
  sessionToken: string | null;
  hostname: string;
  deviceName: string;
  isEncrypted: boolean;
  remembered: boolean;
  laptopClipboard: string | null;
  clipboardUpdatedAt: number | null;
  clipboardFeedback: ClipboardSyncFeedback | null;
  systemFeedback: SystemFeedback | null;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onForgetSavedSession: () => void;
}

const SECTIONS: { id: MoreSection; label: string }[] = [
  { id: "media", label: "Media" },
  { id: "numpad", label: "Numpad" },
  { id: "files", label: "Files" },
  { id: "clipboard", label: "Clipboard" },
  { id: "macros", label: "Macros" },
  { id: "present", label: "Slides" },
  { id: "system", label: "System" },
  { id: "settings", label: "Settings" },
];

export function MoreTab({
  send,
  sessionToken,
  hostname,
  deviceName,
  isEncrypted,
  remembered,
  laptopClipboard,
  clipboardUpdatedAt,
  clipboardFeedback,
  systemFeedback,
  settings,
  onUpdateSettings,
  onForgetSavedSession,
}: MoreTabProps) {
  const [section, setSection] = useState<MoreSection>("media");

  return (
    <section aria-label="More tools tab" className="flex flex-col gap-3 pb-2">
      {/* 2x4 sub-navigation pill grid */}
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
      {section === "numpad" && <NumpadPanel send={send} />}
      {section === "files" && <FilesPanel sessionToken={sessionToken} />}
      {section === "clipboard" && (
        <ClipboardPanel
          send={send}
          laptopClipboard={laptopClipboard}
          clipboardUpdatedAt={clipboardUpdatedAt}
          clipboardFeedback={clipboardFeedback}
        />
      )}
      {section === "macros" && <MacrosPanel send={send} />}
      {section === "present" && <PresentationPanel send={send} />}
      {section === "system" && (
        <SystemPanel send={send} systemFeedback={systemFeedback} />
      )}
      {section === "settings" && (
        <SettingsPanel
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          hostname={hostname}
          deviceName={deviceName}
          isEncrypted={isEncrypted}
          remembered={remembered}
          onForgetSavedSession={onForgetSavedSession}
        />
      )}
    </section>
  );
}
