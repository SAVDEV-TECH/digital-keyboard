"use client";

import { useState } from "react";
import {
  formatShortcutKeys,
  loadStoredMacros,
  parseShortcutCombo,
  saveStoredMacros,
  type MacroItem,
  type MacroKind,
} from "@/lib/macros";
import type { ClientMessage } from "@/lib/protocol";

interface MacrosPanelProps {
  send: (msg: ClientMessage) => boolean;
}

function vibrate(ms = 12) {
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

export function MacrosPanel({ send }: MacrosPanelProps) {
  const [macros, setMacros] = useState<MacroItem[]>(() => loadStoredMacros());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [label, setLabel] = useState<string>("");
  const [kind, setKind] = useState<MacroKind>("text");
  const [textValue, setTextValue] = useState<string>("");
  const [pressEnter, setPressEnter] = useState<boolean>(false);
  const [shortcutCombo, setShortcutCombo] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);
  const [lastFiredId, setLastFiredId] = useState<string | null>(null);

  const persist = (next: MacroItem[]) => {
    setMacros(next);
    saveStoredMacros(next);
  };

  const openNewForm = () => {
    setEditingId(null);
    setLabel("");
    setKind("text");
    setTextValue("");
    setPressEnter(false);
    setShortcutCombo("");
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditForm = (macro: MacroItem) => {
    setEditingId(macro.id);
    setLabel(macro.label);
    setKind(macro.kind);
    setTextValue(macro.text ?? "");
    setPressEnter(Boolean(macro.pressEnter));
    setShortcutCombo(macro.keys ? macro.keys.join("+") : "");
    setFormError(null);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingId(null);
    setFormError(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedLabel = label.trim().slice(0, 40);
    if (!trimmedLabel) {
      setFormError("Give this macro a short label.");
      return;
    }

    let nextItem: MacroItem;
    if (kind === "text") {
      if (!textValue) {
        setFormError("Enter the text snippet to type.");
        return;
      }
      if (textValue.length > 5000) {
        setFormError("Text snippet cannot exceed 5,000 characters.");
        return;
      }
      nextItem = {
        id: editingId ?? `macro-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: trimmedLabel,
        kind: "text",
        text: textValue,
        pressEnter,
      };
    } else {
      const parsed = parseShortcutCombo(shortcutCombo);
      if (!parsed.keys) {
        setFormError(parsed.error ?? "Invalid shortcut.");
        return;
      }
      nextItem = {
        id: editingId ?? `macro-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: trimmedLabel,
        kind: "shortcut",
        keys: parsed.keys,
      };
    }

    if (editingId) {
      persist(macros.map((m) => (m.id === editingId ? nextItem : m)));
    } else {
      persist([...macros, nextItem]);
    }
    closeForm();
  };

  const handleDelete = (id: string) => {
    persist(macros.filter((m) => m.id !== id));
    if (editingId === id) {
      closeForm();
    }
  };

  const triggerMacro = (macro: MacroItem) => {
    vibrate(14);
    if (macro.kind === "text" && macro.text) {
      send({ type: "text", value: macro.text });
      if (macro.pressEnter) {
        send({ type: "key", key: "enter", action: "tap" });
      }
    } else if (macro.kind === "shortcut" && macro.keys && macro.keys.length > 0) {
      send({ type: "shortcut", keys: macro.keys });
    }
    setLastFiredId(macro.id);
    window.setTimeout(() => {
      setLastFiredId((curr) => (curr === macro.id ? null : curr));
    }, 260);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Custom Macros</h2>
          <p className="text-xs text-zinc-400">
            One-tap text snippets (email, code) or custom shortcuts
          </p>
        </div>
        <button
          type="button"
          onClick={isFormOpen ? closeForm : openNewForm}
          className="shrink-0 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white active:scale-95 active:bg-emerald-500"
        >
          {isFormOpen ? "Cancel" : "+ New Macro"}
        </button>
      </div>

      {/* Add / Edit form */}
      {isFormOpen && (
        <form
          onSubmit={handleSave}
          className="flex flex-col gap-3 rounded-2xl border border-zinc-700 bg-zinc-900 p-3.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">
              {editingId ? "Edit Macro" : "Create Macro"}
            </span>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setKind("text");
                  setFormError(null);
                }}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  kind === "text"
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400"
                }`}
              >
                Text
              </button>
              <button
                type="button"
                onClick={() => {
                  setKind("shortcut");
                  setFormError(null);
                }}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  kind === "shortcut"
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400"
                }`}
              >
                Shortcut
              </button>
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-xs text-zinc-400">Button label</span>
            <input
              type="text"
              maxLength={40}
              placeholder="e.g. Work Email"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          {kind === "text" ? (
            <>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-zinc-400">Text to type</span>
                <textarea
                  rows={3}
                  maxLength={5000}
                  placeholder="name@example.com or code snippet..."
                  value={textValue}
                  onChange={(e) => setTextValue(e.target.value)}
                  className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={pressEnter}
                  onChange={(e) => setPressEnter(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 accent-emerald-500"
                />
                Press Enter after typing
              </label>
            </>
          ) : (
            <label className="flex flex-col gap-1">
              <span className="text-xs text-zinc-400">
                Keys separated by + (e.g. ctrl+shift+t)
              </span>
              <input
                type="text"
                placeholder="ctrl+shift+t"
                value={shortcutCombo}
                onChange={(e) => setShortcutCombo(e.target.value)}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
              />
            </label>
          )}

          {formError && (
            <p role="alert" className="text-xs text-red-400">
              {formError}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white active:bg-emerald-500"
            >
              {editingId ? "Save Changes" : "Add Macro"}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={() => handleDelete(editingId)}
                className="rounded-xl border border-red-900/70 bg-red-950/40 px-3.5 py-2.5 text-sm font-medium text-red-300 active:bg-red-900/40"
              >
                Delete
              </button>
            )}
          </div>
        </form>
      )}

      {/* Saved macros list */}
      {macros.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
          No macros yet. Tap &ldquo;+ New Macro&rdquo; to save your email address,
          snippets, or favorite shortcuts.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5">
          {macros.map((macro) => {
            const isFlashing = lastFiredId === macro.id;
            const preview =
              macro.kind === "text"
                ? `${macro.text ?? ""}${macro.pressEnter ? " ↵" : ""}`
                : formatShortcutKeys(macro.keys ?? []);

            return (
              <div
                key={macro.id}
                className={`flex items-stretch gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-1.5 transition-all ${
                  isFlashing ? "ring-2 ring-emerald-400/70" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => triggerMacro(macro)}
                  className="flex min-w-0 flex-1 flex-col items-start justify-center rounded-xl px-3 py-2 text-left active:bg-zinc-800"
                >
                  <div className="flex w-full items-center gap-2">
                    <span className="truncate text-sm font-semibold text-zinc-100">
                      {macro.label}
                    </span>
                    <span className="shrink-0 rounded-md bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400 uppercase">
                      {macro.kind}
                    </span>
                  </div>
                  <span className="mt-0.5 w-full truncate font-mono text-xs text-zinc-400">
                    {preview}
                  </span>
                </button>

                <button
                  type="button"
                  aria-label={`Edit ${macro.label}`}
                  onClick={() => openEditForm(macro)}
                  className="shrink-0 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-300 active:bg-zinc-800"
                >
                  Edit
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
