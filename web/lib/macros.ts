import { SPECIAL_KEY_SET } from "./protocol";

export type MacroKind = "text" | "shortcut" | "workflow";

export type MacroStep =
  | { type: "text"; value: string; pressEnter?: boolean }
  | { type: "shortcut"; keys: string[] }
  | { type: "url"; url: string }
  | { type: "app"; app: string }
  | { type: "delay"; ms: number };

export interface MacroItem {
  id: string;
  label: string;
  kind: MacroKind;
  text?: string;
  pressEnter?: boolean;
  keys?: string[];
  steps?: MacroStep[];
}

export const MACROS_STORAGE_KEY = "digital_keyboard_macros_v1";

export const WORKFLOW_APPS = [
  "browser",
  "explorer",
  "notepad",
  "calculator",
  "terminal",
  "task_manager",
  "settings",
  "paint",
  "vscode",
  "snipping_tool",
] as const;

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
    id: "starter-snip",
    label: "Screenshot Snip",
    kind: "shortcut",
    keys: ["win", "shift", "s"],
  },
  {
    id: "starter-morning-desk",
    label: "Morning Workspace",
    kind: "workflow",
    steps: [
      { type: "url", url: "https://mail.google.com" },
      { type: "delay", ms: 500 },
      { type: "app", app: "calculator" },
    ],
  },
];

const SINGLE_CHAR_RE = /^[a-z0-9]$/;
const ALLOWED_WORKFLOW_APP_SET = new Set<string>(WORKFLOW_APPS);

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

export function describeStep(step: MacroStep): string {
  if (step.type === "text") {
    return `Type "${step.value.slice(0, 24)}${step.value.length > 24 ? "…" : ""}"${step.pressEnter ? " ↵" : ""}`;
  }
  if (step.type === "shortcut") {
    return formatShortcutKeys(step.keys);
  }
  if (step.type === "url") {
    return `Open ${step.url}`;
  }
  if (step.type === "app") {
    return `Launch ${step.app}`;
  }
  return `Wait ${step.ms}ms`;
}

function sanitizeStep(raw: unknown): MacroStep | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  if (s.type === "text" && typeof s.value === "string" && s.value.length > 0) {
    return {
      type: "text",
      value: s.value.slice(0, 5000),
      pressEnter: Boolean(s.pressEnter),
    };
  }
  if (
    s.type === "shortcut" &&
    Array.isArray(s.keys) &&
    s.keys.length >= 1 &&
    s.keys.length <= 6 &&
    s.keys.every((k) => typeof k === "string" && isAllowedKeyName(k))
  ) {
    return {
      type: "shortcut",
      keys: (s.keys as string[]).map((k) => k.trim().toLowerCase()),
    };
  }
  if (s.type === "url" && typeof s.url === "string" && s.url.trim().length > 0) {
    return { type: "url", url: s.url.trim().slice(0, 2048) };
  }
  if (
    s.type === "app" &&
    typeof s.app === "string" &&
    ALLOWED_WORKFLOW_APP_SET.has(s.app.trim().toLowerCase())
  ) {
    return { type: "app", app: s.app.trim().toLowerCase() };
  }
  if (s.type === "delay" && typeof s.ms === "number" && Number.isFinite(s.ms)) {
    return {
      type: "delay",
      ms: Math.max(100, Math.min(5000, Math.round(s.ms))),
    };
  }
  return null;
}

export function sanitizeMacroList(parsed: unknown): MacroItem[] {
  if (!Array.isArray(parsed)) return [];
  const valid: MacroItem[] = [];
  for (const item of parsed) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof (item as MacroItem).id !== "string" ||
      typeof (item as MacroItem).label !== "string"
    ) {
      continue;
    }
    const m = item as MacroItem;
    if (m.kind === "text" && typeof m.text === "string") {
      valid.push({
        id: m.id,
        label: m.label.slice(0, 40),
        kind: "text",
        text: m.text.slice(0, 5000),
        pressEnter: Boolean(m.pressEnter),
      });
    } else if (
      m.kind === "shortcut" &&
      Array.isArray(m.keys) &&
      m.keys.length >= 1 &&
      m.keys.length <= 6 &&
      m.keys.every((k) => typeof k === "string" && isAllowedKeyName(k))
    ) {
      valid.push({
        id: m.id,
        label: m.label.slice(0, 40),
        kind: "shortcut",
        keys: m.keys.map((k) => k.trim().toLowerCase()),
      });
    } else if (m.kind === "workflow" && Array.isArray(m.steps)) {
      const steps = m.steps
        .map(sanitizeStep)
        .filter((st): st is MacroStep => st !== null)
        .slice(0, 12);
      if (steps.length > 0) {
        valid.push({
          id: m.id,
          label: m.label.slice(0, 40),
          kind: "workflow",
          steps,
        });
      }
    }
  }
  return valid;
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
    return sanitizeMacroList(JSON.parse(raw));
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

export function exportMacrosJson(macros: MacroItem[]): string {
  return JSON.stringify({ version: 2, macros }, null, 2);
}

export function parseImportedMacrosJson(rawText: string): {
  macros: MacroItem[] | null;
  error: string | null;
} {
  try {
    const parsed = JSON.parse(rawText);
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray(parsed.macros)
        ? parsed.macros
        : null;
    if (!list) {
      return { macros: null, error: "File does not contain a valid macros array." };
    }
    const clean = sanitizeMacroList(list);
    if (clean.length === 0) {
      return { macros: null, error: "No valid macros found in JSON file." };
    }
    return { macros: clean, error: null };
  } catch {
    return { macros: null, error: "Invalid JSON file." };
  }
}
