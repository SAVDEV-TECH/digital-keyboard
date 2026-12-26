"use client";

export function ShortcutsTab() {
  return (
    <section
      aria-label="Shortcuts tab"
      className="flex h-full flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-center"
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-violet-500/15 text-xl text-violet-400">
        ⌘
      </div>
      <h2 className="text-lg font-semibold text-zinc-100">Shortcuts</h2>
      <p className="mt-2 max-w-xs text-sm text-zinc-400">
        One-tap Copy, Paste, Cut, Undo, Save, Select All, Alt+Tab, Task View,
        and Lock buttons will be built in Phase 4.
      </p>
    </section>
  );
}
