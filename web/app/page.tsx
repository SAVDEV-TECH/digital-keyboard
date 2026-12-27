"use client";

import { useCallback, useEffect, useState } from "react";
import { KeysTab } from "@/components/KeysTab";
import { MoreTab } from "@/components/MoreTab";
import { PinGate } from "@/components/PinGate";
import { ShortcutsTab } from "@/components/ShortcutsTab";
import { TrackpadTab } from "@/components/TrackpadTab";
import { TypeTab } from "@/components/TypeTab";
import type { ModifierKeyName } from "@/lib/protocol";
import { triggerHaptic, useAppSettings } from "@/lib/settings";
import { useAgentSocket } from "@/lib/socket";
import { useWakeLock } from "@/lib/useWakeLock";

type TabId = "type" | "keys" | "shortcuts" | "trackpad" | "more";

const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: "type", label: "Type", icon: "⌨" },
  { id: "keys", label: "Keys", icon: "Fn" },
  { id: "shortcuts", label: "Shortcuts", icon: "⌘" },
  { id: "trackpad", label: "Trackpad", icon: "⌖" },
  { id: "more", label: "More", icon: "⊞" },
];

const INITIAL_MODIFIERS: Record<ModifierKeyName, boolean> = {
  ctrl: false,
  alt: false,
  shift: false,
  win: false,
};

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabId>("type");
  const [heldModifiers, setHeldModifiers] =
    useState<Record<ModifierKeyName, boolean>>(INITIAL_MODIFIERS);
  const { settings, updateSettings } = useAppSettings();

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  const handleConnectionLost = useCallback(() => {
    setHeldModifiers(INITIAL_MODIFIERS);
  }, []);

  const socket = useAgentSocket({ onConnectionLost: handleConnectionLost });

  useWakeLock(socket.status === "connected");

  const toggleModifier = useCallback(
    (mod: ModifierKeyName) => {
      setHeldModifiers((prev) => {
        const nextHeld = !prev[mod];
        socket.send({
          type: "key",
          key: mod,
          action: nextHeld ? "down" : "up",
        });
        return { ...prev, [mod]: nextHeld };
      });
    },
    [socket],
  );

  const releaseAllModifiers = useCallback(() => {
    setHeldModifiers((prev) => {
      (Object.keys(prev) as ModifierKeyName[]).forEach((mod) => {
        if (prev[mod]) {
          socket.send({ type: "key", key: mod, action: "up" });
        }
      });
      return INITIAL_MODIFIERS;
    });
  }, [socket]);

  // Show PinGate until authenticated (keep main UI visible during brief auto-reconnects)
  const showController =
    socket.status === "connected" ||
    (socket.hasPairedOnce &&
      (socket.status === "reconnecting" || socket.status === "connecting"));

  if (!showController) {
    return (
      <PinGate
        status={socket.status}
        hasSavedToken={socket.hasSavedToken}
        defaultDeviceName={socket.deviceName}
        authError={socket.authError}
        attemptsLeft={socket.attemptsLeft}
        retryAfter={socket.retryAfter}
        notice={socket.notice}
        isAuthenticating={socket.isAuthenticating}
        onSubmitPin={socket.submitPin}
        onReconnect={socket.reconnect}
        onForgetSavedSession={socket.forgetSavedSession}
      />
    );
  }

  const isConnected = socket.status === "connected";
  const statusDotClass = isConnected
    ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
    : "bg-amber-400 animate-pulse";

  const batteryPct = socket.laptopStatus?.battery_percent ?? null;
  const batteryCharging = socket.laptopStatus?.charging ?? false;

  return (
    <div
      data-theme={settings.theme}
      className="mx-auto flex h-dvh w-full max-w-lg flex-col overflow-hidden bg-zinc-950 text-zinc-100"
    >
      {/* Top status bar */}
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-label={isConnected ? "Connected" : "Reconnecting"}
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusDotClass}`}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="truncate text-sm font-semibold tracking-tight text-zinc-100">
                {socket.hostname || "Laptop"}
              </h1>
              {socket.isEncrypted && (
                <span
                  title="Encrypted HTTPS / WSS connection"
                  className="shrink-0 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300"
                >
                  🔒 TLS
                </span>
              )}
              {socket.remembered && (
                <span className="shrink-0 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                  Saved
                </span>
              )}
              {batteryPct !== null && (
                <span
                  title="Laptop battery"
                  className="shrink-0 rounded-md bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-300"
                >
                  {batteryCharging ? "⚡" : "🔋"}
                  {batteryPct}%
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400">
              {isConnected ? "Connected" : "Reconnecting..."}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-label="Privacy Boss Key (Mute and hide windows)"
            title="Mute audio & hide all windows"
            onClick={() => {
              triggerHaptic(20);
              socket.send({ type: "privacy_shield", mode: "hide_mute" });
            }}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-sm text-amber-300 active:scale-95 active:bg-amber-500/20"
          >
            🛡
          </button>

          <button
            type="button"
            onClick={socket.disconnect}
            className="h-8 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-300 active:bg-zinc-800"
          >
            Disconnect
          </button>
        </div>
      </header>

      {/* Active tab content */}
      <main className="min-h-0 flex-1 overflow-y-auto p-3">
        {activeTab === "type" && (
          <TypeTab
            send={socket.send}
            heldModifiers={heldModifiers}
            onToggleModifier={toggleModifier}
          />
        )}
        {activeTab === "keys" && (
          <KeysTab
            send={socket.send}
            heldModifiers={heldModifiers}
            onToggleModifier={toggleModifier}
            onReleaseAllModifiers={releaseAllModifiers}
          />
        )}
        {activeTab === "shortcuts" && <ShortcutsTab send={socket.send} />}
        {activeTab === "trackpad" && (
          <TrackpadTab
            send={socket.send}
            naturalScroll={settings.naturalScroll}
            tapToClick={settings.tapToClick}
          />
        )}
        {activeTab === "more" && (
          <MoreTab
            send={socket.send}
            sessionToken={socket.sessionToken}
            hostname={socket.hostname}
            deviceName={socket.deviceName}
            isEncrypted={socket.isEncrypted}
            remembered={socket.remembered}
            laptopClipboard={socket.laptopClipboard}
            clipboardUpdatedAt={socket.clipboardUpdatedAt}
            clipboardFeedback={socket.clipboardFeedback}
            systemFeedback={socket.systemFeedback}
            launchFeedback={socket.launchFeedback}
            laptopStatus={socket.laptopStatus}
            audioStatus={socket.audioStatus}
            settings={settings}
            onUpdateSettings={updateSettings}
            onForgetSavedSession={socket.forgetSavedSession}
          />
        )}
      </main>

      {/* Bottom tab bar */}
      <nav
        aria-label="Primary tabs"
        className="grid shrink-0 grid-cols-5 gap-1 border-t border-zinc-800/80 bg-zinc-950 px-1.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-medium transition-colors active:scale-95 ${
                isActive
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              }`}
            >
              <span aria-hidden="true" className="text-base leading-none">
                {tab.icon}
              </span>
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
