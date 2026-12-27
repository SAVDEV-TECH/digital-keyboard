"use client";

import { useRef, useState } from "react";
import {
  describeStep,
  exportMacrosJson,
  formatShortcutKeys,
  loadStoredMacros,
  parseImportedMacrosJson,
  parseShortcutCombo,
  saveStoredMacros,
  WORKFLOW_APPS,
  type MacroItem,
  type MacroKind,
  type MacroStep,
} from "@/lib/macros";
import type { ClientMessage } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";

interface MacrosPanelProps {
  send: (msg: ClientMessage) => boolean;
}

type DraftStepType = MacroStep["type"];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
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
  const [workflowSteps, setWorkflowSteps] = useState<MacroStep[]>([]);

  // Draft step builder for workflow macros
  const [stepType, setStepType] = useState<DraftStepType>("text");
  const [stepText, setStepText] = useState<string>("");
  const [stepEnter, setStepEnter] = useState<boolean>(false);
  const [stepKeys, setStepKeys] = useState<string>("");
  const [stepUrl, setStepUrl] = useState<string>("");
  const [stepApp, setStepApp] = useState<string>("calculator");
  const [stepDelayMs, setStepDelayMs] = useState<string>("500");

  const [formError, setFormError] = useState<string | null>(null);
  const [runningStatus, setRunningStatus] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [lastFiredId, setLastFiredId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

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
    setWorkflowSteps([]);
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
    setWorkflowSteps(macro.steps ? [...macro.steps] : []);
    setFormError(null);
    setIsFormOpen(true);
  };

  const closeForm = () => {
    setIsFormOpen(false);
    setEditingId(null);
    setFormError(null);
  };

  const handleAddWorkflowStep = () => {
    setFormError(null);
    if (workflowSteps.length >= 12) {
      setFormError("Workflows can have at most 12 steps.");
      return;
    }

    if (stepType === "text") {
      if (!stepText) {
        setFormError("Enter text for this step.");
        return;
      }
      setWorkflowSteps((prev) => [
        ...prev,
        { type: "text", value: stepText.slice(0, 5000), pressEnter: stepEnter },
      ]);
      setStepText("");
      setStepEnter(false);
      return;
    }

    if (stepType === "shortcut") {
      const parsed = parseShortcutCombo(stepKeys);
      if (!parsed.keys) {
        setFormError(parsed.error ?? "Invalid shortcut.");
        return;
      }
      setWorkflowSteps((prev) => [
        ...prev,
        { type: "shortcut", keys: parsed.keys! },
      ]);
      setStepKeys("");
      return;
    }

    if (stepType === "url") {
      const cleaned = stepUrl.trim();
      if (!cleaned) {
        setFormError("Enter a website URL for this step.");
        return;
      }
      setWorkflowSteps((prev) => [...prev, { type: "url", url: cleaned }]);
      setStepUrl("");
      return;
    }

    if (stepType === "app") {
      setWorkflowSteps((prev) => [...prev, { type: "app", app: stepApp }]);
      return;
    }

    const ms = Math.max(100, Math.min(5000, Math.round(Number(stepDelayMs) || 500)));
    setWorkflowSteps((prev) => [...prev, { type: "delay", ms }]);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedLabel = label.trim().slice(0, 40);
    if (!trimmedLabel) {
      setFormError("Give this macro a short label.");
      return;
    }

    const id =
      editingId ??
      `macro-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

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
        id,
        label: trimmedLabel,
        kind: "text",
        text: textValue,
        pressEnter,
      };
    } else if (kind === "shortcut") {
      const parsed = parseShortcutCombo(shortcutCombo);
      if (!parsed.keys) {
        setFormError(parsed.error ?? "Invalid shortcut.");
        return;
      }
      nextItem = {
        id,
        label: trimmedLabel,
        kind: "shortcut",
        keys: parsed.keys,
      };
    } else {
      if (workflowSteps.length === 0) {
        setFormError("Add at least 1 step to your workflow.");
        return;
      }
      nextItem = {
        id,
        label: trimmedLabel,
        kind: "workflow",
        steps: workflowSteps,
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

  const triggerMacro = async (macro: MacroItem) => {
    triggerHaptic(14);
    setLastFiredId(macro.id);
    window.setTimeout(() => {
      setLastFiredId((curr) => (curr === macro.id ? null : curr));
    }, 300);

    if (macro.kind === "text" && macro.text) {
      send({ type: "text", value: macro.text });
      if (macro.pressEnter) {
        send({ type: "key", key: "enter", action: "tap" });
      }
      return;
    }

    if (macro.kind === "shortcut" && macro.keys && macro.keys.length > 0) {
      send({ type: "shortcut", keys: macro.keys });
      return;
    }

    if (macro.kind === "workflow" && macro.steps && macro.steps.length > 0) {
      const total = macro.steps.length;
      for (let i = 0; i < total; i++) {
        const step = macro.steps[i];
        setRunningStatus(
          `Running "${macro.label}" (${i + 1}/${total}): ${describeStep(step)}`,
        );
        if (step.type === "text") {
          send({ type: "text", value: step.value });
          if (step.pressEnter) {
            send({ type: "key", key: "enter", action: "tap" });
          }
        } else if (step.type === "shortcut") {
          send({ type: "shortcut", keys: step.keys });
        } else if (step.type === "url") {
          send({ type: "open_url", url: step.url });
        } else if (step.type === "app") {
          send({ type: "launch_app", app: step.app });
        } else if (step.type === "delay") {
          await sleep(step.ms);
        }
        if (step.type !== "delay" && i < total - 1) {
          await sleep(80);
        }
      }
      setRunningStatus(`Completed "${macro.label}" (${total} steps).`);
      window.setTimeout(() => setRunningStatus(null), 2200);
    }
  };

  const handleExport = () => {
    triggerHaptic(10);
    const json = exportMacrosJson(macros);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "digital-keyboard-macros.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    setBackupNotice(`Exported ${macros.length} macros to JSON.`);
    window.setTimeout(() => setBackupNotice(null), 3000);
  };

  const handleImportFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      const text = await files[0].text();
      const parsed = parseImportedMacrosJson(text);
      if (!parsed.macros) {
        setBackupNotice(parsed.error ?? "Import failed.");
        return;
      }
      persist(parsed.macros);
      setBackupNotice(`Imported ${parsed.macros.length} macros.`);
    } catch {
      setBackupNotice("Could not read macro backup file.");
    } finally {
      if (importInputRef.current) importInputRef.current.value = "";
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-zinc-100">
            Macros &amp; Workflows
          </h2>
          <p className="text-xs text-zinc-400">
            1-tap text, shortcuts, or multi-step chains
          </p>
        </div>
        <button
          type="button"
          onClick={isFormOpen ? closeForm : openNewForm}
          className="shrink-0 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white active:scale-95 active:bg-emerald-500"
        >
          {isFormOpen ? "Cancel" : "+ New"}
        </button>
      </div>

      {/* Backup / Restore row */}
      <div className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs">
        <span className="text-zinc-400">JSON Backup</span>
        <div className="flex gap-1.5">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            aria-label="Import macros JSON"
            onChange={(e) => void handleImportFile(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleExport}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-200"
          >
            Export
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-200"
          >
            Import
          </button>
        </div>
      </div>

      {runningStatus && (
        <p
          role="status"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
        >
          {runningStatus}
        </p>
      )}

      {backupNotice && (
        <p
          role="status"
          className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-300"
        >
          {backupNotice}
        </p>
      )}

      {/* Add / Edit form */}
      {isFormOpen && (
        <form
          onSubmit={handleSave}
          className="flex flex-col gap-3 rounded-2xl border border-zinc-700 bg-zinc-900 p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">
              {editingId ? "Edit" : "Create"}
            </span>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-950 p-0.5 text-xs">
              {(["text", "shortcut", "workflow"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setKind(k);
                    setFormError(null);
                  }}
                  className={`rounded-md px-2 py-1 font-medium capitalize ${
                    kind === k ? "bg-zinc-800 text-white" : "text-zinc-400"
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-xs text-zinc-400">Button label</span>
            <input
              type="text"
              maxLength={40}
              placeholder="e.g. Morning Desk"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-emerald-500 focus:outline-none"
            />
          </label>

          {kind === "text" && (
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
          )}

          {kind === "shortcut" && (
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

          {kind === "workflow" && (
            <div className="flex flex-col gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-2.5">
              <span className="text-[11px] font-semibold text-zinc-400 uppercase">
                Workflow Steps ({workflowSteps.length}/12)
              </span>

              {workflowSteps.length > 0 && (
                <ol className="flex flex-col gap-1 text-xs">
                  {workflowSteps.map((st, idx) => (
                    <li
                      key={idx}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5"
                    >
                      <span className="min-w-0 truncate text-zinc-200">
                        {idx + 1}. {describeStep(st)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setWorkflowSteps((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        className="shrink-0 text-xs text-red-400"
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ol>
              )}

              <div className="grid grid-cols-5 gap-1 pt-1 text-[10px]">
                {(
                  [
                    { id: "text", label: "Text" },
                    { id: "shortcut", label: "Keys" },
                    { id: "url", label: "URL" },
                    { id: "app", label: "App" },
                    { id: "delay", label: "Wait" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStepType(opt.id)}
                    className={`h-7 rounded-md font-semibold ${
                      stepType === opt.id
                        ? "bg-emerald-600 text-white"
                        : "bg-zinc-900 text-zinc-400"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {stepType === "text" && (
                <div className="flex flex-col gap-1.5">
                  <input
                    type="text"
                    placeholder="Text to type"
                    value={stepText}
                    onChange={(e) => setStepText(e.target.value)}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-white"
                  />
                  <label className="flex items-center gap-1.5 text-[11px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={stepEnter}
                      onChange={(e) => setStepEnter(e.target.checked)}
                      className="h-3.5 w-3.5 accent-emerald-500"
                    />
                    Press Enter after
                  </label>
                </div>
              )}

              {stepType === "shortcut" && (
                <input
                  type="text"
                  placeholder="e.g. ctrl+v"
                  value={stepKeys}
                  onChange={(e) => setStepKeys(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              )}

              {stepType === "url" && (
                <input
                  type="text"
                  placeholder="https://youtube.com"
                  value={stepUrl}
                  onChange={(e) => setStepUrl(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-white"
                />
              )}

              {stepType === "app" && (
                <select
                  aria-label="Choose app to launch"
                  value={stepApp}
                  onChange={(e) => setStepApp(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-white"
                >
                  {WORKFLOW_APPS.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              )}

              {stepType === "delay" && (
                <input
                  type="number"
                  min={100}
                  max={5000}
                  step={100}
                  value={stepDelayMs}
                  onChange={(e) => setStepDelayMs(e.target.value)}
                  className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-white"
                />
              )}

              <button
                type="button"
                onClick={handleAddWorkflowStep}
                className="h-8 rounded-lg border border-emerald-600/50 bg-emerald-600/20 text-xs font-semibold text-emerald-300"
              >
                + Add Step
              </button>
            </div>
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
          No macros yet. Tap &ldquo;+ New&rdquo; to create text snippets,
          shortcuts, or multi-step workflows.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5">
          {macros.map((macro) => {
            const isFlashing = lastFiredId === macro.id;
            const preview =
              macro.kind === "text"
                ? `${macro.text ?? ""}${macro.pressEnter ? " ↵" : ""}`
                : macro.kind === "shortcut"
                  ? formatShortcutKeys(macro.keys ?? [])
                  : `${macro.steps?.length ?? 0} steps: ${(macro.steps ?? [])
                      .map(describeStep)
                      .join(" → ")}`;

            return (
              <div
                key={macro.id}
                className={`flex items-stretch gap-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-1.5 transition-all ${
                  isFlashing ? "ring-2 ring-emerald-400/70" : ""
                }`}
              >
                <button
                  type="button"
                  onClick={() => void triggerMacro(macro)}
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
