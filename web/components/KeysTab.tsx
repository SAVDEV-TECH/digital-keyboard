"use client";

export function KeysTab() {
  return (
    <section
      aria-label="Keys tab"
      className="flex h-full flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-center"
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-sky-500/15 text-lg font-mono font-semibold text-sky-400">
        Fn
      </div>
      <h2 className="text-lg font-semibold text-zinc-100">Special Keys</h2>
      <p className="mt-2 max-w-xs text-sm text-zinc-400">
        F1–F12, arrows, navigation keys, Windows key, and holdable modifiers
        (Ctrl, Alt, Shift) will be built in Phase 4.
      </p>
    </section>
  );
}
