"use client";

import { useCallback, useEffect, useState } from "react";
import { KeysTab } from "@/components/KeysTab";
import { MoreTab } from "@/components/MoreTab";
import { PinGate } from "@/components/PinGate";
import { ShortcutsTab } from "@/components/ShortcutsTab";
import { TrackpadTab } from "@/components/TrackpadTab";
import { TypeTab } from "@/components/TypeTab";
import {
  WEB_APP_SHORT_VERSION,
  WEB_APP_VERSION,
  type ModifierKeyName,
} from "@/lib/protocol";
import {
  QUICK_ACTION_CATALOG,
  triggerHaptic,
  useAppSettings,
} from "@/lib/settings";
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

const QUICK_ACTION_MAP = new Map(QUICK_ACTION_CATALOG.map((a) => [a.id, a]));

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabId>("type");
  const [isTypingFullscreen, setIsTypingFullscreen] = useState<boolean>(false);
  const [isTrackpadFullscreen, setIsTrackpadFullscreen] = useState<boolean>(false);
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
  const pinnedActions = settings.quickBar
    .map((id) => QUICK_ACTION_MAP.get(id))
    .filter((a): a is NonNullable<typeof a> => Boolean(a));
  const fullscreenActive =
    (activeTab === "type" && isTypingFullscreen) ||
    (activeTab === "trackpad" && isTrackpadFullscreen);
  const fullHeightTab = activeTab === "type" || activeTab === "trackpad";
  const versionMismatch =
    Boolean(socket.agentVersion) && socket.agentVersion !== WEB_APP_VERSION;

  return (
    <div
      data-theme={settings.theme}
      className={`mx-auto flex h-dvh w-full flex-col overflow-hidden bg-zinc-950 text-zinc-100 ${
        fullscreenActive ? "fixed inset-0 z-50 max-w-none" : "max-w-lg"
      }`}
    >
      {/* Top status bar (hidden in Fullscreen Mode) */}
      {!fullscreenActive && (
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 px-3.5 py-2">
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
                <span
                  title={`Phone UI v${WEB_APP_VERSION}`}
                  className="shrink-0 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300"
                >
                  {WEB_APP_SHORT_VERSION}
                </span>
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
                {socket.castStatus?.active && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("more")}
                    className="shrink-0 rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200"
                  >
                    🎬 Casting
                  </button>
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
                {isConnected
                  ? socket.latencyMs !== null
                    ? `Connected · ${socket.latencyMs}ms`
                    : "Connected"
                  : "Reconnecting..."}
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
      )}

      {/* Auto-reload banner if laptop agent version differs from cached phone UI */}
      {!fullscreenActive && versionMismatch && socket.agentVersion && (
        <button
          type="button"
          onClick={() => {
            window.location.replace(
              `${window.location.pathname}?v=${encodeURIComponent(socket.agentVersion || "")}`,
            );
          }}
          className="shrink-0 border-b border-emerald-500/40 bg-emerald-600/20 px-3 py-1.5 text-center text-xs font-semibold text-emerald-200 active:bg-emerald-600/30"
        >
          Laptop is on v{socket.agentVersion} — Tap here to reload latest phone UI
        </button>
      )}

      {/* V6: Customizable Quick-Action Bar (hidden in Fullscreen Mode) */}
      {!fullscreenActive && settings.showQuickBar && pinnedActions.length > 0 && (
        <div
          aria-label="Quick actions bar"
          className="grid shrink-0 grid-cols-4 gap-1.5 border-b border-zinc-800/80 bg-zinc-950 px-3 py-1.5"
        >
          {pinnedActions.map((action) => (
            <button
              key={action.id}
              type="button"
              onClick={() => {
                triggerHaptic(12);
                socket.send(action.message);
              }}
              className="flex h-8 items-center justify-center truncate rounded-lg border border-zinc-800 bg-zinc-900 px-1 text-[11px] font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
            >
              {action.shortLabel}
            </button>
          ))}
        </div>
      )}

      {/* Active tab content — flex-col guarantees Trackpad & Type fill 100% height on mobile */}
      <main
        className={`flex min-h-0 flex-1 flex-col ${
          fullHeightTab ? "overflow-hidden" : "overflow-y-auto"
        } ${
          activeTab === "trackpad"
            ? "p-1.5"
            : fullscreenActive
              ? "p-2"
              : "p-3"
        }`}
      >
        {activeTab === "type" && (
          <TypeTab
            send={socket.send}
            heldModifiers={heldModifiers}
            onToggleModifier={toggleModifier}
            isFullscreen={isTypingFullscreen}
            autoFullscreen={settings.autoFullscreenTyping}
            onSetFullscreen={setIsTypingFullscreen}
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
            isFullscreen={isTrackpadFullscreen}
            onSetFullscreen={setIsTrackpadFullscreen}
          />
        )}
        {activeTab === "more" && (
          <MoreTab
            send={socket.send}
            sessionToken={socket.sessionToken}
            hostname={socket.hostname}
            agentVersion={socket.agentVersion}
            deviceName={socket.deviceName}
            latencyMs={socket.latencyMs}
            isEncrypted={socket.isEncrypted}
            remembered={socket.remembered}
            laptopClipboard={socket.laptopClipboard}
            clipboardUpdatedAt={socket.clipboardUpdatedAt}
            clipboardFeedback={socket.clipboardFeedback}
            systemFeedback={socket.systemFeedback}
            launchFeedback={socket.launchFeedback}
            laptopStatus={socket.laptopStatus}
            audioStatus={socket.audioStatus}
            timerStatus={socket.timerStatus}
            castStatus={socket.castStatus}
            activeCastFile={socket.activeCastFile}
            onRegisterCastFile={socket.registerCastFile}
            settings={settings}
            onUpdateSettings={updateSettings}
            onForgetSavedSession={socket.forgetSavedSession}
          />
        )}
      </main>

      {/* Bottom tab bar (hidden in Fullscreen Mode) */}
      {!fullscreenActive && (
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
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id !== "type") {
                    setIsTypingFullscreen(false);
                  }
                  if (tab.id !== "trackpad") {
                    setIsTrackpadFullscreen(false);
                  }
                }}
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
      )}
    </div>
  );
}
