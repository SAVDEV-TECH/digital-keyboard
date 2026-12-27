import { SPECIAL_KEY_SET } from "./protocol";

export type MacroKind = "text" | "shortcut";

export interface MacroItem {
  id: string;
  label: string;
  kind: MacroKind;
  text?: string;
  pressEnter?: boolean;
  keys?: string[];
}

export const MACROS_STORAGE_KEY = "digital_keyboard_macros_v1";

export const DEFAULT_MACROS: MacroItem[] = [
  {
    id: "starter-greeting",
    label: "Quick Greeting",
    kind: "text",
    text: "Thanks! I'll follow up shortly.",
    pressEnter: false,
  },
  {
    id: "starter-new-tab",
    label: "New Tab",
    kind: "shortcut",
    keys: ["ctrl", "t"],
  },
  {
    id: "starter-reopen-tab",
    label: "Reopen Tab",
    kind: "shortcut",
    keys: ["ctrl", "shift", "t"],
  },
  {
    id: "starter-snip",
    label: "Screenshot Snip",
    kind: "shortcut",
    keys: ["win", "shift", "s"],
  },
];

const SINGLE_CHAR_RE = /^[a-z0-9]$/;

export function isAllowedKeyName(key: string): boolean {
  const normalized = key.trim().toLowerCase();
  return SPECIAL_KEY_SET.has(normalized) || SINGLE_CHAR_RE.test(normalized);
}

export function parseShortcutCombo(raw: string): {
  keys: string[] | null;
  error: string | null;
} {
  const parts = raw
    .split("+")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  if (parts.length === 0) {
    return { keys: null, error: "Enter at least 1 key (e.g. ctrl+shift+t)." };
  }
  if (parts.length > 6) {
    return { keys: null, error: "Shortcuts can have at most 6 keys." };
  }

  for (const key of parts) {
    if (!isAllowedKeyName(key)) {
      return {
        keys: null,
        error: `Unsupported key "${key}". Use a-z, 0-9, ctrl, alt, shift, win, tab, enter, esc, f1-f12, etc.`,
      };
    }
  }
  return { keys: parts, error: null };
}

export function formatShortcutKeys(keys: string[]): string {
  return keys
    .map((k) =>
      k.length === 1
        ? k.toUpperCase()
        : k
            .split("_")
            .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
            .join(" "),
    )
    .join(" + ");
}

export function loadStoredMacros(): MacroItem[] {
  if (typeof window === "undefined") {
    return DEFAULT_MACROS;
  }
  try {
    const raw = window.localStorage.getItem(MACROS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_MACROS;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return DEFAULT_MACROS;
    }
    const valid: MacroItem[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.label === "string" &&
        (item.kind === "text" || item.kind === "shortcut")
      ) {
        if (item.kind === "text" && typeof item.text === "string") {
          valid.push({
            id: item.id,
            label: item.label.slice(0, 40),
            kind: "text",
            text: item.text.slice(0, 5000),
            pressEnter: Boolean(item.pressEnter),
          });
        } else if (
          item.kind === "shortcut" &&
          Array.isArray(item.keys) &&
          item.keys.length >= 1 &&
          item.keys.length <= 6 &&
          item.keys.every((k: unknown) => typeof k === "string" && isAllowedKeyName(k))
        ) {
          valid.push({
            id: item.id,
            label: item.label.slice(0, 40),
            kind: "shortcut",
            keys: item.keys.map((k: string) => k.trim().toLowerCase()),
          });
        }
      }
    }
    return valid;
  } catch {
    return DEFAULT_MACROS;
  }
}

export function saveStoredMacros(macros: MacroItem[]): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(MACROS_STORAGE_KEY, JSON.stringify(macros));
  } catch {
    // Ignore storage errors in private browsing
  }
}
