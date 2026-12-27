"use client";

import { useSyncExternalStore } from "react";

export type ThemeMode = "dark" | "amoled" | "light";

export interface AppSettings {
  theme: ThemeMode;
  haptics: boolean;
  naturalScroll: boolean;
  tapToClick: boolean;
}

export const SETTINGS_STORAGE_KEY = "digital_keyboard_settings_v1";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  haptics: true,
  naturalScroll: true,
  tapToClick: true,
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
    return {
      theme,
      haptics: typeof parsed.haptics === "boolean" ? parsed.haptics : true,
      naturalScroll:
        typeof parsed.naturalScroll === "boolean" ? parsed.naturalScroll : true,
      tapToClick:
        typeof parsed.tapToClick === "boolean" ? parsed.tapToClick : true,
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
