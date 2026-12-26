"use client";

import { useState } from "react";
import { KeysTab } from "@/components/KeysTab";
import { ShortcutsTab } from "@/components/ShortcutsTab";
import { TrackpadTab } from "@/components/TrackpadTab";
import { TypeTab } from "@/components/TypeTab";

type TabId = "type" | "keys" | "shortcuts" | "trackpad";

const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: "type", label: "Type", icon: "⌨" },
  { id: "keys", label: "Keys", icon: "Fn" },
  { id: "shortcuts", label: "Shortcuts", icon: "⌘" },
  { id: "trackpad", label: "Trackpad", icon: "⌖" },
];

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabId>("type");

  return (
    <div className="mx-auto flex h-dvh w-full max-w-lg flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      {/* Top status bar */}
      <header className="flex shrink-0 items-center justify-between border-b border-zinc-800/80 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full bg-zinc-500"
          />
          <h1 className="text-base font-semibold tracking-tight text-zinc-100">
            Digital Keyboard
          </h1>
        </div>
        <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-xs font-medium text-zinc-400">
          Phase 1 · Skeleton
        </span>
      </header>

      {/* Active tab content */}
      <main className="min-h-0 flex-1 overflow-y-auto p-3">
        {activeTab === "type" && <TypeTab />}
        {activeTab === "keys" && <KeysTab />}
        {activeTab === "shortcuts" && <ShortcutsTab />}
        {activeTab === "trackpad" && <TrackpadTab />}
      </main>

      {/* Bottom tab bar with thumb-friendly touch targets */}
      <nav
        aria-label="Primary tabs"
        className="grid shrink-0 grid-cols-4 gap-1 border-t border-zinc-800/80 bg-zinc-950 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-medium transition-colors active:scale-95 ${
                isActive
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              }`}
            >
              <span aria-hidden="true" className="text-base leading-none">
                {tab.icon}
              </span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
