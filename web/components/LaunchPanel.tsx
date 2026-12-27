"use client";

import { useState } from "react";
import type { ClientMessage } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import type { LaunchFeedback } from "@/lib/socket";

interface LaunchPanelProps {
  send: (msg: ClientMessage) => boolean;
  launchFeedback: LaunchFeedback | null;
}

const QUICK_SITES = [
  { label: "YouTube", url: "https://www.youtube.com" },
  { label: "Google", url: "https://www.google.com" },
  { label: "Gmail", url: "https://mail.google.com" },
  { label: "GitHub", url: "https://github.com" },
];

const WINDOWS_APPS = [
  { id: "browser", label: "Browser", icon: "🌐" },
  { id: "explorer", label: "Files", icon: "📁" },
  { id: "notepad", label: "Notepad", icon: "📝" },
  { id: "calculator", label: "Calculator", icon: "🧮" },
  { id: "terminal", label: "Terminal", icon: "💻" },
  { id: "task_manager", label: "Task Mgr", icon: "📊" },
  { id: "settings", label: "Settings", icon: "⚙" },
  { id: "paint", label: "Paint", icon: "🎨" },
  { id: "vscode", label: "VS Code", icon: "⚡" },
  { id: "snipping_tool", label: "Snipping", icon: "✂" },
];

export function LaunchPanel({ send, launchFeedback }: LaunchPanelProps) {
  const [urlInput, setUrlInput] = useState("");

  const handleOpenUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned) return;
    triggerHaptic(14);
    send({ type: "open_url", url: cleaned });
    setUrlInput("");
  };

  const openQuickSite = (url: string) => {
    triggerHaptic(12);
    send({ type: "open_url", url });
  };

  const launchApp = (appId: string) => {
    triggerHaptic(14);
    send({ type: "launch_app", app: appId });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Open URL on Laptop */}
      <form
        onSubmit={handleOpenUrl}
        className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5"
      >
        <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          Open Link on Laptop Browser
        </span>

        <div className="flex gap-2">
          <input
            type="text"
            inputMode="url"
            aria-label="Website URL to open on laptop"
            placeholder="youtube.com or https://..."
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!urlInput.trim()}
            className="shrink-0 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white active:scale-95 active:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            Open
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {QUICK_SITES.map((site) => (
            <button
              key={site.label}
              type="button"
              onClick={() => openQuickSite(site.url)}
              className="h-9 rounded-xl border border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-200 active:scale-95 active:bg-zinc-800"
            >
              {site.label}
            </button>
          ))}
        </div>
      </form>

      {/* Quick App Launcher */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <span className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
          Launch Windows App
        </span>

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          {WINDOWS_APPS.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => launchApp(app.id)}
              className="flex h-13 items-center gap-2.5 rounded-2xl border border-zinc-800 bg-zinc-900 px-3.5 text-left text-sm font-semibold text-zinc-100 active:scale-95 active:bg-zinc-800"
            >
              <span aria-hidden="true" className="text-lg">
                {app.icon}
              </span>
              <span className="truncate">{app.label}</span>
            </button>
          ))}
        </div>
      </div>

      {launchFeedback && (
        <p
          role="status"
          className={`rounded-xl border px-3 py-2 text-xs ${
            launchFeedback.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-amber-500/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          {launchFeedback.message}
        </p>
      )}
    </div>
  );
}
