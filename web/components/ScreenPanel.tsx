"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AbsoluteMouseAction, ClientMessage } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import { getAgentHttpBaseUrl } from "@/lib/socket";

interface ScreenPanelProps {
  send: (msg: ClientMessage) => boolean;
  sessionToken: string | null;
}

interface MonitorItem {
  id: string;
  label: string;
  width: number;
  height: number;
  is_primary: boolean;
}

type AutoRateMs = 0 | 2000 | 1000;
type ZoomLevel = 1 | 1.5 | 2;

const TAP_ACTIONS: { id: AbsoluteMouseAction; label: string }[] = [
  { id: "click", label: "Click" },
  { id: "double_click", label: "2× Click" },
  { id: "right_click", label: "Right" },
  { id: "move", label: "Move" },
];

export function ScreenPanel({ send, sessionToken }: ScreenPanelProps) {
  const [monitors, setMonitors] = useState<MonitorItem[]>([]);
  const [activeMonitor, setActiveMonitor] = useState<string>("0");
  const [zoom, setZoom] = useState<ZoomLevel>(1);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [resolution, setResolution] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [autoRate, setAutoRate] = useState<AutoRateMs>(0);
  const [tapAction, setTapAction] = useState<AbsoluteMouseAction>("click");
  const [ripple, setRipple] = useState<{ xPct: number; yPct: number } | null>(
    null,
  );

  const objectUrlRef = useRef<string | null>(null);
  const inFlightRef = useRef<boolean>(false);

  const fetchMonitors = useCallback(async () => {
    if (!sessionToken) return;
    try {
      const base = getAgentHttpBaseUrl();
      const resp = await fetch(`${base}/api/screen/monitors`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
        cache: "no-store",
      });
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.monitors) && data.monitors.length > 0) {
          setMonitors(data.monitors);
        }
      }
    } catch {
      // Ignore monitor list failures
    }
  }, [sessionToken]);

  const fetchFrame = useCallback(
    async (monitorOverride?: string) => {
      if (!sessionToken || inFlightRef.current) return;
      inFlightRef.current = true;
      setIsLoading(true);
      const targetMon = monitorOverride ?? activeMonitor;
      try {
        const base = getAgentHttpBaseUrl();
        const qs = new URLSearchParams({
          max_width: zoom > 1 ? "1280" : "960",
          quality: "65",
          monitor: targetMon,
        });
        const resp = await fetch(`${base}/api/screen?${qs.toString()}`, {
          headers: { Authorization: `Bearer ${sessionToken}` },
          cache: "no-store",
        });
        if (!resp.ok) {
          let msg = `Screen unavailable (${resp.status})`;
          try {
            const data = await resp.json();
            if (data?.message) msg = data.message;
          } catch {
            // Ignore non-JSON errors
          }
          setError(msg);
          return;
        }
        const w = resp.headers.get("X-Screen-Width");
        const h = resp.headers.get("X-Screen-Height");
        if (w && h) {
          setResolution(`${w}×${h}`);
        }
        const blob = await resp.blob();
        const nextUrl = URL.createObjectURL(blob);
        const prevUrl = objectUrlRef.current;
        objectUrlRef.current = nextUrl;
        setImageUrl(nextUrl);
        setError(null);
        if (prevUrl) {
          URL.revokeObjectURL(prevUrl);
        }
      } catch {
        setError("Could not reach laptop screen stream.");
      } finally {
        inFlightRef.current = false;
        setIsLoading(false);
      }
    },
    [activeMonitor, sessionToken, zoom],
  );

  // Initial monitor list + frame grab
  useEffect(() => {
    const id = window.setTimeout(() => {
      void fetchMonitors();
      void fetchFrame();
    }, 0);
    return () => {
      window.clearTimeout(id);
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, [fetchFrame, fetchMonitors]);

  // Optional auto-refresh loop
  useEffect(() => {
    if (autoRate === 0) return;
    const id = window.setInterval(() => {
      void fetchFrame();
    }, autoRate);
    return () => window.clearInterval(id);
  }, [autoRate, fetchFrame]);

  const handleTapImage = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xNorm = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yNorm = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    triggerHaptic(14);
    send({
      type: "mouse_abs",
      x_norm: xNorm,
      y_norm: yNorm,
      action: tapAction,
      monitor: activeMonitor,
    });
    setRipple({ xPct: xNorm * 100, yPct: yNorm * 100 });
    window.setTimeout(() => setRipple(null), 450);
    window.setTimeout(() => {
      void fetchFrame();
    }, 260);
  };

  return (
    <div className="flex flex-col gap-2.5">
      {/* Multi-monitor selector (shown whenever 2+ monitors are detected) */}
      {monitors.length > 1 && (
        <div
          aria-label="Display selector"
          className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5"
        >
          {monitors.map((mon) => {
            const selected = mon.id === activeMonitor;
            return (
              <button
                key={mon.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  triggerHaptic(8);
                  setActiveMonitor(mon.id);
                  void fetchFrame(mon.id);
                }}
                className={`h-8 shrink-0 rounded-xl border px-3 text-xs font-semibold ${
                  selected
                    ? "border-emerald-500 bg-emerald-600 text-white"
                    : "border-zinc-800 bg-zinc-900 text-zinc-300"
                }`}
              >
                {mon.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Top controls: Refresh + Auto-Live + Zoom */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-2.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(10);
            void fetchFrame();
          }}
          className="h-9 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white active:scale-95 active:bg-emerald-500"
        >
          {isLoading ? "Loading…" : "↻ Refresh"}
        </button>

        <div className="flex items-center gap-1 rounded-xl bg-zinc-950 p-0.5 text-[11px]">
          {(
            [
              { z: 1, label: "1×" },
              { z: 1.5, label: "1.5×" },
              { z: 2, label: "2×" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.z}
              type="button"
              aria-pressed={zoom === opt.z}
              onClick={() => {
                triggerHaptic(8);
                setZoom(opt.z);
              }}
              className={`rounded-lg px-2 py-1 font-mono font-semibold ${
                zoom === opt.z ? "bg-zinc-800 text-white" : "text-zinc-400"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-zinc-950 p-0.5 text-[11px]">
          {(
            [
              { ms: 0, label: "Manual" },
              { ms: 2000, label: "2s" },
              { ms: 1000, label: "1s" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.ms}
              type="button"
              onClick={() => setAutoRate(opt.ms)}
              className={`rounded-lg px-2 py-1 font-medium ${
                autoRate === opt.ms
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Screen viewport (scrollable when zoomed to 1.5x / 2x) */}
      <div className="max-h-72 overflow-auto rounded-2xl border border-zinc-800 bg-zinc-950">
        {imageUrl ? (
          <div
            role="button"
            tabIndex={0}
            aria-label="Laptop screen view (tap to click)"
            onClick={handleTapImage}
            style={{ width: `${zoom * 100}%` }}
            className="relative cursor-crosshair select-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl}
              alt="Live laptop screen"
              className="block h-auto w-full"
              draggable={false}
            />
            {ripple && (
              <span
                style={{ left: `${ripple.xPct}%`, top: `${ripple.yPct}%` }}
                className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-emerald-400 bg-emerald-400/30"
              />
            )}
          </div>
        ) : (
          <div className="flex h-48 flex-col items-center justify-center p-4 text-center text-xs text-zinc-400">
            {error ? (
              <p className="text-amber-300">{error}</p>
            ) : (
              <p>Loading laptop screen snapshot…</p>
            )}
          </div>
        )}
      </div>

      {/* Tap action mode */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-2.5">
        <div className="mb-2 flex items-center justify-between text-[11px] text-zinc-400">
          <span>Tap on screen performs:</span>
          {resolution && <span className="font-mono">{resolution}</span>}
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {TAP_ACTIONS.map((item) => {
            const active = tapAction === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  triggerHaptic(8);
                  setTapAction(item.id);
                }}
                className={`h-10 rounded-xl border text-xs font-semibold ${
                  active
                    ? "border-emerald-500 bg-emerald-600 text-white"
                    : "border-zinc-800 bg-zinc-900 text-zinc-300"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
