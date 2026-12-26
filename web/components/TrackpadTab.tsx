"use client";

export function TrackpadTab() {
  return (
    <section
      aria-label="Trackpad tab"
      className="flex h-full flex-col items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 text-center"
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500/15 text-2xl text-amber-400">
        ⌖
      </div>
      <h2 className="text-lg font-semibold text-zinc-100">Trackpad</h2>
      <p className="mt-2 max-w-xs text-sm text-zinc-400">
        Full-screen mouse pad with drag, tap-to-click, right-click, two-finger
        scroll, and drag-and-drop buttons will be built in Phase 5.
      </p>
    </section>
  );
}
