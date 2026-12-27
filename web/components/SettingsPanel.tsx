"use client";

import { useCallback, useEffect, useState } from "react";
import { WEB_APP_VERSION } from "@/lib/protocol";
import {
  QUICK_ACTION_CATALOG,
  triggerHaptic,
  type AppSettings,
  type QuickActionId,
  type ThemeMode,
} from "@/lib/settings";
import { getAgentHttpBaseUrl } from "@/lib/socket";

interface SettingsPanelProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  sessionToken: string | null;
  hostname: string;
  agentVersion: string | null;
  deviceName: string;
  latencyMs: number | null;
  isEncrypted: boolean;
  remembered: boolean;
  onForgetSavedSession: () => void;
}

interface PairedDeviceItem {
  id: string;
  name: string;
  paired_at: string;
  last_seen: string;
  is_current: boolean;
}

const THEMES: { id: ThemeMode; label: string; desc: string }[] = [
  { id: "dark", label: "Dark", desc: "Default slate" },
  { id: "amoled", label: "AMOLED", desc: "True black" },
  { id: "light", label: "Light", desc: "Daytime high-contrast" },
];

export function SettingsPanel({
  settings,
  onUpdateSettings,
  sessionToken,
  hostname,
  agentVersion,
  deviceName,
  latencyMs,
  isEncrypted,
  remembered,
  onForgetSavedSession,
}: SettingsPanelProps) {
  const [devices, setDevices] = useState<PairedDeviceItem[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);
  const [localDeviceName, setLocalDeviceName] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<{
    ok: boolean;
    current_version: string;
    latest_version: string | null;
    update_available: boolean;
    release_url: string;
    download_url: string | null;
    message: string;
  } | null>(null);

  const toggleQuickAction = (actionId: QuickActionId) => {
    triggerHaptic(8);
    const exists = settings.quickBar.includes(actionId);
    if (exists) {
      if (settings.quickBar.length <= 1) return;
      onUpdateSettings({
        quickBar: settings.quickBar.filter((id) => id !== actionId),
      });
    } else if (settings.quickBar.length < 4) {
      onUpdateSettings({ quickBar: [...settings.quickBar, actionId] });
    } else {
      // Replace oldest pinned item when 4 are already selected
      onUpdateSettings({ quickBar: [...settings.quickBar.slice(1), actionId] });
    }
  };

  const handleCheckUpdates = async () => {
    if (!sessionToken || checkingUpdate) return;
    triggerHaptic(10);
    setCheckingUpdate(true);
    try {
      const base = getAgentHttpBaseUrl();
      const resp = await fetch(`${base}/api/update-check`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: "no-store",
      });
      if (resp.ok) {
        const data = await resp.json();
        setUpdateResult(data);
      }
    } catch {
      setUpdateResult({
        ok: false,
        current_version: "6.0.0",
        latest_version: null,
        update_available: false,
        release_url: "https://github.com/SAVDEV-TECH/digital-keyboard/releases",
        download_url: null,
        message: "Could not check for updates.",
      });
    } finally {
      setCheckingUpdate(false);
    }
  };

  const loadDevices = useCallback(async () => {
    if (!sessionToken) return;
    setLoadingDevices(true);
    try {
      const base = getAgentHttpBaseUrl();
      const resp = await fetch(`${base}/api/devices`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: "no-store",
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.devices)) {
          setDevices(data.devices);
        }
      }
    } catch {
      // Ignore fetch errors
    } finally {
      setLoadingDevices(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      void loadDevices();
    }, 0);
    return () => window.clearTimeout(id);
  }, [loadDevices]);

  const handleSaveRename = async (deviceId: string) => {
    const trimmed = renameDraft.trim();
    if (!sessionToken || !trimmed) return;
    triggerHaptic(10);
    try {
      const base = getAgentHttpBaseUrl();
      const resp = await fetch(
        `${base}/api/devices/${encodeURIComponent(deviceId)}/rename`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${sessionToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ name: trimmed }),
        },
      );
      if (resp.ok) {
        const isSelf = devices.some((d) => d.id === deviceId && d.is_current);
        if (isSelf) {
          setLocalDeviceName(trimmed);
          try {
            window.localStorage.setItem("digital_keyboard_device_name", trimmed);
          } catch {
            // Ignore storage errors
          }
        }
        setEditingId(null);
        setRenameDraft("");
        setDeviceNotice(`Renamed device to "${trimmed}".`);
        void loadDevices();
      }
    } catch {
      setDeviceNotice("Could not rename device.");
    }
  };

  const handleRevokeDevice = async (dev: PairedDeviceItem) => {
    if (!sessionToken) return;
    triggerHaptic(16);
    try {
      const base = getAgentHttpBaseUrl();
      const resp = await fetch(
        `${base}/api/devices/${encodeURIComponent(dev.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${sessionToken}` },
        },
      );
      if (resp.ok) {
        setDeviceNotice(`Removed "${dev.name}" from remembered phones.`);
        if (!dev.is_current) {
          void loadDevices();
        }
      }
    } catch {
      setDeviceNotice("Could not revoke device.");
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Theme Selector */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          Appearance Theme
        </span>
        <div className="mt-2.5 grid grid-cols-3 gap-2">
          {THEMES.map((t) => {
            const active = settings.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  triggerHaptic(10);
                  onUpdateSettings({ theme: t.id });
                }}
                className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 text-center transition-colors ${
                  active
                    ? "border-emerald-500 bg-emerald-600 text-white"
                    : "border-zinc-800 bg-zinc-900 text-zinc-200"
                }`}
              >
                <span className="text-xs font-semibold">{t.label}</span>
                <span
                  className={`mt-0.5 text-[10px] ${
                    active ? "text-emerald-100" : "text-zinc-400"
                  }`}
                >
                  {t.desc}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* V6: Customizable Quick-Action Bar */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">
              Quick-Action Home Bar ({settings.quickBar.length}/4)
            </p>
            <p className="text-[11px] text-zinc-400">
              Pin up to 4 favorite actions below the top header
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.showQuickBar}
            onChange={(e) =>
              onUpdateSettings({ showQuickBar: e.target.checked })
            }
            className="h-5 w-5 accent-emerald-500"
          />
        </label>

        {settings.showQuickBar && (
          <div className="grid grid-cols-2 gap-1.5">
            {QUICK_ACTION_CATALOG.map((action) => {
              const pinned = settings.quickBar.includes(action.id);
              return (
                <button
                  key={action.id}
                  type="button"
                  aria-pressed={pinned}
                  onClick={() => toggleQuickAction(action.id)}
                  className={`h-9 rounded-xl border px-2.5 text-left text-xs font-medium transition-colors ${
                    pinned
                      ? "border-emerald-500/60 bg-emerald-600/20 text-emerald-200"
                      : "border-zinc-800 bg-zinc-950 text-zinc-400"
                  }`}
                >
                  {pinned ? "✓ " : ""}
                  {action.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Input & Trackpad Preferences */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          Input &amp; Trackpad
        </span>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5">
          <div>
            <p className="text-sm font-medium text-zinc-100">Haptic vibration</p>
            <p className="text-[11px] text-zinc-400">
              Subtle vibration on key taps and gestures
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.haptics}
            onChange={(e) => onUpdateSettings({ haptics: e.target.checked })}
            className="h-5 w-5 accent-emerald-500"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5">
          <div>
            <p className="text-sm font-medium text-zinc-100">Natural two-finger scroll</p>
            <p className="text-[11px] text-zinc-400">
              Turn off for classic Windows scroll direction
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.naturalScroll}
            onChange={(e) =>
              onUpdateSettings({ naturalScroll: e.target.checked })
            }
            className="h-5 w-5 accent-emerald-500"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5">
          <div>
            <p className="text-sm font-medium text-zinc-100">Auto-fullscreen while typing</p>
            <p className="text-[11px] text-zinc-400">
              Automatically expand the keyboard to full screen on tap or landscape rotation
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.autoFullscreenTyping}
            onChange={(e) =>
              onUpdateSettings({ autoFullscreenTyping: e.target.checked })
            }
            className="h-5 w-5 accent-emerald-500"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5">
          <div>
            <p className="text-sm font-medium text-zinc-100">Tap-to-click on trackpad</p>
            <p className="text-[11px] text-zinc-400">
              Turn off to only click with Left/Right buttons
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.tapToClick}
            onChange={(e) => onUpdateSettings({ tapToClick: e.target.checked })}
            className="h-5 w-5 accent-emerald-500"
          />
        </label>
      </div>

      {/* Per-Device Remembered Phones Manager */}
      <div className="flex flex-col gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold tracking-wide text-zinc-400 uppercase">
            Remembered Phones ({devices.length})
          </span>
          <button
            type="button"
            onClick={() => void loadDevices()}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-300"
          >
            {loadingDevices ? "…" : "↻"}
          </button>
        </div>

        {deviceNotice && (
          <p role="status" className="text-emerald-400">
            {deviceNotice}
          </p>
        )}

        {devices.length === 0 ? (
          <p className="text-zinc-500">No phones saved on this laptop yet.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {devices.map((dev) => (
              <li
                key={dev.id}
                className="flex flex-col gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-2.5"
              >
                {editingId === dev.id ? (
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      maxLength={48}
                      aria-label="New phone name"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveRename(dev.id)}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded-lg border border-zinc-700 px-2 py-1 text-zinc-300"
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold text-zinc-100">
                        {dev.name}
                      </span>
                      {dev.is_current && (
                        <span className="ml-1.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                          This phone
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(dev.id);
                          setRenameDraft(dev.name);
                        }}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRevokeDevice(dev)}
                        className="rounded-lg border border-red-900/60 bg-red-950/30 px-2 py-1 text-[11px] font-medium text-red-300"
                      >
                        Revoke
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Connection Diagnostics & Security */}
      <div className="flex flex-col gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5 text-xs">
        <span className="font-semibold tracking-wide text-zinc-400 uppercase">
          Connection Diagnostics
        </span>
        <div className="flex items-center justify-between py-0.5">
          <span className="text-zinc-400">Laptop</span>
          <span className="font-mono font-semibold text-zinc-100">
            {hostname || "Laptop"}
          </span>
        </div>
        <div className="flex items-center justify-between py-0.5">
          <span className="text-zinc-400">Phone UI Version</span>
          <span className="font-mono font-semibold text-emerald-400">
            v{WEB_APP_VERSION}
          </span>
        </div>
        <div className="flex items-center justify-between py-0.5">
          <span className="text-zinc-400">Laptop Agent</span>
          <span className="font-mono font-semibold text-zinc-100">
            {agentVersion ? `v${agentVersion}` : "Connected"}
          </span>
        </div>
        <div className="flex items-center justify-between py-0.5">
          <span className="text-zinc-400">This Phone</span>
          <span className="font-semibold text-zinc-100">
            {localDeviceName ?? deviceName}
          </span>
        </div>
        <div className="flex items-center justify-between py-0.5">
          <span className="text-zinc-400">Wi-Fi Latency</span>
          <span className="font-mono font-semibold text-emerald-400">
            {latencyMs !== null ? `${latencyMs} ms` : "Measuring…"}
          </span>
        </div>
        <div className="flex items-center justify-between py-0.5">
          <span className="text-zinc-400">Transport</span>
          <span
            className={`font-semibold ${
              isEncrypted ? "text-emerald-400" : "text-amber-300"
            }`}
          >
            {isEncrypted ? "🔒 HTTPS / WSS Encrypted" : "Local Wi-Fi (HTTP)"}
          </span>
        </div>

        {remembered && (
          <button
            type="button"
            onClick={onForgetSavedSession}
            className="mt-1 h-10 w-full rounded-xl border border-red-900/60 bg-red-950/30 text-xs font-semibold text-red-200 active:bg-red-900/40"
          >
            Forget Saved Pairing on This Phone
          </button>
        )}
      </div>

      {/* Software Updates */}
      <div className="flex flex-col gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold tracking-wide text-zinc-400 uppercase">
            Software Updates
          </span>
          <button
            type="button"
            disabled={checkingUpdate || !sessionToken}
            onClick={() => void handleCheckUpdates()}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white active:scale-95 active:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            {checkingUpdate ? "Checking…" : "Check for Updates"}
          </button>
        </div>

        {updateResult && (
          <div
            role="status"
            className={`rounded-xl border px-3 py-2 ${
              updateResult.update_available
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : updateResult.ok
                  ? "border-zinc-800 bg-zinc-950 text-zinc-300"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-200"
            }`}
          >
            <p>{updateResult.message}</p>
            {updateResult.update_available && (
              <a
                href={updateResult.download_url || updateResult.release_url}
                target="_blank"
                rel="noreferrer"
                className="mt-1.5 inline-block font-semibold text-emerald-400 underline"
              >
                Download v{updateResult.latest_version} →
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
