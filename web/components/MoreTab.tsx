"use client";

import { useState } from "react";
import { CastPanel } from "@/components/CastPanel";
import { ClipboardPanel } from "@/components/ClipboardPanel";
import { FilesPanel } from "@/components/FilesPanel";
import { LaunchPanel } from "@/components/LaunchPanel";
import { MacrosPanel } from "@/components/MacrosPanel";
import { MediaPanel } from "@/components/MediaPanel";
import { NumpadPanel } from "@/components/NumpadPanel";
import { PresentationPanel } from "@/components/PresentationPanel";
import { ScreenPanel } from "@/components/ScreenPanel";
import { SettingsPanel } from "@/components/SettingsPanel";
import { SystemPanel } from "@/components/SystemPanel";
import type {
  AudioStatus,
  CastStatus,
  ClientMessage,
  LaptopStatus,
  TimerStatus,
} from "@/lib/protocol";
import type { AppSettings } from "@/lib/settings";
import type {
  ClipboardSyncFeedback,
  LaunchFeedback,
  SystemFeedback,
} from "@/lib/socket";

export type MoreSection =
  | "cast"
  | "media"
  | "screen"
  | "files"
  | "apps"
  | "numpad"
  | "clipboard"
  | "macros"
  | "present"
  | "system"
  | "settings";

interface MoreTabProps {
  send: (msg: ClientMessage) => boolean;
  sessionToken: string | null;
  hostname: string;
  agentVersion: string | null;
  deviceName: string;
  latencyMs: number | null;
  isEncrypted: boolean;
  remembered: boolean;
  laptopClipboard: string | null;
  clipboardUpdatedAt: number | null;
  clipboardFeedback: ClipboardSyncFeedback | null;
  systemFeedback: SystemFeedback | null;
  launchFeedback: LaunchFeedback | null;
  laptopStatus: LaptopStatus | null;
  audioStatus: AudioStatus | null;
  timerStatus: TimerStatus | null;
  castStatus: CastStatus | null;
  activeCastFile: File | null;
  onRegisterCastFile: (sessionId: string | null, file: File | null) => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onForgetSavedSession: () => void;
}

const SECTIONS: { id: MoreSection; label: string }[] = [
  { id: "cast", label: "🎬 Cast" },
  { id: "media", label: "Media" },
  { id: "screen", label: "Screen" },
  { id: "files", label: "Files" },
  { id: "apps", label: "Apps" },
  { id: "numpad", label: "Num" },
  { id: "clipboard", label: "Clip" },
  { id: "macros", label: "Macro" },
  { id: "present", label: "Slides" },
  { id: "system", label: "System" },
  { id: "settings", label: "Prefs" },
];

export function MoreTab({
  send,
  sessionToken,
  hostname,
  agentVersion,
  deviceName,
  latencyMs,
  isEncrypted,
  remembered,
  laptopClipboard,
  clipboardUpdatedAt,
  clipboardFeedback,
  systemFeedback,
  launchFeedback,
  laptopStatus,
  audioStatus,
  timerStatus,
  castStatus,
  activeCastFile,
  onRegisterCastFile,
  settings,
  onUpdateSettings,
  onForgetSavedSession,
}: MoreTabProps) {
  const [section, setSection] = useState<MoreSection>("cast");

  return (
    <section aria-label="More tools tab" className="flex flex-col gap-3 pb-2">
      {/* Sub-navigation pill grid */}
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
              className={`min-h-9 rounded-xl px-1 text-[11px] font-semibold transition-colors ${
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

      {section === "cast" && (
        <CastPanel
          send={send}
          sessionToken={sessionToken}
          castStatus={castStatus}
          activeCastFile={activeCastFile}
          onRegisterCastFile={onRegisterCastFile}
        />
      )}
      {section === "media" && (
        <MediaPanel send={send} audioStatus={audioStatus} />
      )}
      {section === "screen" && (
        <ScreenPanel send={send} sessionToken={sessionToken} />
      )}
      {section === "files" && <FilesPanel sessionToken={sessionToken} />}
      {section === "apps" && (
        <LaunchPanel send={send} launchFeedback={launchFeedback} />
      )}
      {section === "numpad" && <NumpadPanel send={send} />}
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
        <SystemPanel
          send={send}
          systemFeedback={systemFeedback}
          laptopStatus={laptopStatus}
          timerStatus={timerStatus}
        />
      )}
      {section === "settings" && (
        <SettingsPanel
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          sessionToken={sessionToken}
          hostname={hostname}
          agentVersion={agentVersion}
          deviceName={deviceName}
          latencyMs={latencyMs}
          isEncrypted={isEncrypted}
          remembered={remembered}
          onForgetSavedSession={onForgetSavedSession}
        />
      )}
    </section>
  );
}
