"use client";

import {
  triggerHaptic,
  type AppSettings,
  type ThemeMode,
} from "@/lib/settings";

interface SettingsPanelProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  hostname: string;
  deviceName: string;
  isEncrypted: boolean;
  remembered: boolean;
  onForgetSavedSession: () => void;
}

const THEMES: { id: ThemeMode; label: string; desc: string }[] = [
  { id: "dark", label: "Dark", desc: "Default slate" },
  { id: "amoled", label: "AMOLED", desc: "True black" },
  { id: "light", label: "Light", desc: "Daytime high-contrast" },
];

export function SettingsPanel({
  settings,
  onUpdateSettings,
  hostname,
  deviceName,
  isEncrypted,
  remembered,
  onForgetSavedSession,
}: SettingsPanelProps) {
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

      {/* Connection & Security Info */}
      <div className="flex flex-col gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5 text-xs">
        <span className="font-semibold tracking-wide text-zinc-400 uppercase">
          Connection Info
        </span>
        <div className="flex items-center justify-between py-0.5">
          <span className="text-zinc-400">Laptop</span>
          <span className="font-mono font-semibold text-zinc-100">
            {hostname || "Laptop"}
          </span>
        </div>
        <div className="flex items-center justify-between py-0.5">
          <span className="text-zinc-400">This Phone</span>
          <span className="font-semibold text-zinc-100">{deviceName}</span>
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
        {!isEncrypted && (
          <p className="text-[11px] text-zinc-400">
            Tip: Enable &ldquo;Encrypted HTTPS / WSS QR&rdquo; in the laptop window when on
            shared Wi-Fi.
          </p>
        )}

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
    </div>
  );
}
