"use client";

import { useSyncExternalStore } from "react";
import type { ClientMessage } from "./protocol";

export type ThemeMode = "dark" | "amoled" | "light";

export type QuickActionId =
  | "play_pause"
  | "mute"
  | "screenshot"
  | "next_slide"
  | "copy"
  | "paste"
  | "find_laptop"
  | "lock"
  | "snap_left"
  | "snap_right";

export interface QuickActionDef {
  id: QuickActionId;
  label: string;
  shortLabel: string;
  message: ClientMessage;
}

export const QUICK_ACTION_CATALOG: QuickActionDef[] = [
  {
    id: "play_pause",
    label: "Play / Pause",
    shortLabel: "⏯ Play",
    message: { type: "key", key: "media_play_pause", action: "tap" },
  },
  {
    id: "mute",
    label: "Mute Audio",
    shortLabel: "🔇 Mute",
    message: { type: "key", key: "volume_mute", action: "tap" },
  },
  {
    id: "screenshot",
    label: "Screenshot Snip",
    shortLabel: "✂ Snip",
    message: { type: "shortcut", keys: ["win", "shift", "s"] },
  },
  {
    id: "next_slide",
    label: "Next Slide",
    shortLabel: "→ Slide",
    message: { type: "key", key: "right", action: "tap" },
  },
  {
    id: "copy",
    label: "Copy (Ctrl+C)",
    shortLabel: "Copy",
    message: { type: "shortcut", keys: ["ctrl", "c"] },
  },
  {
    id: "paste",
    label: "Paste (Ctrl+V)",
    shortLabel: "Paste",
    message: { type: "shortcut", keys: ["ctrl", "v"] },
  },
  {
    id: "find_laptop",
    label: "Ring Laptop",
    shortLabel: "🔔 Ring",
    message: { type: "find_laptop" },
  },
  {
    id: "lock",
    label: "Lock Screen",
    shortLabel: "🔒 Lock",
    message: { type: "system", action: "lock" },
  },
  {
    id: "snap_left",
    label: "Snap Left",
    shortLabel: "◧ Left",
    message: { type: "shortcut", keys: ["win", "left"] },
  },
  {
    id: "snap_right",
    label: "Snap Right",
    shortLabel: "◨ Right",
    message: { type: "shortcut", keys: ["win", "right"] },
  },
];

const QUICK_ACTION_IDS = new Set<string>(QUICK_ACTION_CATALOG.map((a) => a.id));

export interface AppSettings {
  theme: ThemeMode;
  haptics: boolean;
  naturalScroll: boolean;
  tapToClick: boolean;
  autoFullscreenTyping: boolean;
  showQuickBar: boolean;
  quickBar: QuickActionId[];
}

export const SETTINGS_STORAGE_KEY = "digital_keyboard_settings_v1";

export const DEFAULT_QUICK_BAR: QuickActionId[] = [
  "play_pause",
  "mute",
  "screenshot",
  "next_slide",
];

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  haptics: true,
  naturalScroll: true,
  tapToClick: true,
  autoFullscreenTyping: true,
  showQuickBar: true,
  quickBar: DEFAULT_QUICK_BAR,
};

let cachedRaw: string | null = null;
let cachedSettings: AppSettings = DEFAULT_SETTINGS;
const listeners = new Set<() => void>();

function parseSettings(raw: string | null): AppSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return DEFAULT_SETTINGS;
    }
    const theme: ThemeMode =
      parsed.theme === "amoled" || parsed.theme === "light" || parsed.theme === "dark"
        ? parsed.theme
        : "dark";

    let quickBar: QuickActionId[] = DEFAULT_QUICK_BAR;
    if (Array.isArray(parsed.quickBar)) {
      const valid: QuickActionId[] = (parsed.quickBar as unknown[]).filter(
        (id: unknown): id is QuickActionId =>
          typeof id === "string" && QUICK_ACTION_IDS.has(id),
      );
      if (valid.length > 0) {
        quickBar = Array.from(new Set<QuickActionId>(valid)).slice(0, 4);
      }
    }

    return {
      theme,
      haptics: typeof parsed.haptics === "boolean" ? parsed.haptics : true,
      naturalScroll:
        typeof parsed.naturalScroll === "boolean" ? parsed.naturalScroll : true,
      tapToClick:
        typeof parsed.tapToClick === "boolean" ? parsed.tapToClick : true,
      autoFullscreenTyping:
        typeof parsed.autoFullscreenTyping === "boolean"
          ? parsed.autoFullscreenTyping
          : true,
      showQuickBar:
        typeof parsed.showQuickBar === "boolean" ? parsed.showQuickBar : true,
      quickBar,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function getSnapshot(): AppSettings {
  if (typeof window === "undefined") {
    return DEFAULT_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      cachedSettings = parseSettings(raw);
    }
    return cachedSettings;
  } catch {
    return cachedSettings;
  }
}

function getServerSnapshot(): AppSettings {
  return DEFAULT_SETTINGS;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  const handleStorage = (ev: StorageEvent) => {
    if (ev.key === SETTINGS_STORAGE_KEY) {
      callback();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }
  return () => {
    listeners.delete(callback);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage);
    }
  };
}

export function updateAppSettings(patch: Partial<AppSettings>): void {
  const next: AppSettings = { ...getSnapshot(), ...patch };
  const serialized = JSON.stringify(next);
  cachedRaw = serialized;
  cachedSettings = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage errors in private browsing
    }
  }
  listeners.forEach((cb) => cb());
}

export function useAppSettings(): {
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
} {
  const settings = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return { settings, updateSettings: updateAppSettings };
}

export function triggerHaptic(ms = 10): void {
  if (!getSnapshot().haptics) {
    return;
  }
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    try {
      navigator.vibrate(ms);
    } catch {
      // Ignore vibration errors
    }
  }
}
