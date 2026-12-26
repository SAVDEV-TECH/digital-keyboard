"use client";

export function TypeTab() {
  return (
    <section
      aria-label="Type tab"
      className="flex h-full flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-center"
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/15 text-2xl text-emerald-400">
        ⌨
      </div>
      <h2 className="text-lg font-semibold text-zinc-100">Type</h2>
      <p className="mt-2 max-w-xs text-sm text-zinc-400">
        Live typing with autocorrect diff, Compose mode, and quick-action bar
        will be built in Phase 3.
      </p>
    </section>
  );
}
