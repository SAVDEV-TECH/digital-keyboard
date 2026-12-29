"use client";

import { useEffect, useRef, useState } from "react";
import type { ClientMessage } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";

interface TrackpadTabProps {
  send: (msg: ClientMessage) => boolean;
  naturalScroll?: boolean;
  tapToClick?: boolean;
  isFullscreen?: boolean;
  onSetFullscreen?: (next: boolean) => void;
}

const SENSITIVITY_KEY = "digital_keyboard_trackpad_sensitivity";
const DEFAULT_SENSITIVITY = 1.8;
const TAP_MAX_MS = 220;
const TAP_MAX_MOVE_PX = 10;
const TWO_FINGER_TAP_MAX_MS = 260;
const TWO_FINGER_TAP_MAX_MOVE_PX = 16;
const LONG_PRESS_MS = 500;
const SCROLL_STEP_PX = 18;

export function TrackpadTab({
  send,
  naturalScroll = true,
  tapToClick = true,
  isFullscreen = false,
  onSetFullscreen,
}: TrackpadTabProps) {
  const [sensitivity, setSensitivity] = useState<number>(() => {
    if (typeof window === "undefined") return DEFAULT_SENSITIVITY;
    const saved = Number(window.localStorage.getItem(SENSITIVITY_KEY));
    return Number.isFinite(saved) && saved >= 0.6 && saved <= 3.5
      ? saved
      : DEFAULT_SENSITIVITY;
  });
  const [dragLock, setDragLock] = useState(false);
  const [gestureHint, setGestureHint] = useState("Drag · Tap · 2-finger scroll");

  // Gesture state refs
  const touchCountPeakRef = useRef(0);
  const touchStartTimeRef = useRef(0);
  const totalMoveRef = useRef(0);
  const lastSingleRef = useRef<{ x: number; y: number } | null>(null);
  const lastTwoMidRef = useRef<{ x: number; y: number } | null>(null);
  const scrollAccumYRef = useRef(0);
  const scrollAccumXRef = useRef(0);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const mouseDraggingRef = useRef(false);
  const lastMouseRef = useRef<{ x: number; y: number } | null>(null);
  const dragLockRef = useRef(false);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    dragLockRef.current = dragLock;
  }, [dragLock]);

  // Release drag lock if user unmounts Trackpad tab while still holding
  useEffect(() => {
    return () => {
      clearLongPress();
      if (dragLockRef.current) {
        send({ type: "mouse_click", button: "left", action: "up" });
      }
    };
  }, [send]);

  const updateSensitivity = (next: number) => {
    setSensitivity(next);
    try {
      window.localStorage.setItem(SENSITIVITY_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  };

  const toggleDragLock = () => {
    triggerHaptic(14);
    setDragLock((prev) => {
      const next = !prev;
      send({
        type: "mouse_click",
        button: "left",
        action: next ? "down" : "up",
      });
      setGestureHint(next ? "Drag Lock ON — move to drag" : "Drag Lock released");
      return next;
    });
  };

  const emitMove = (rawDx: number, rawDy: number) => {
    const speed = Math.hypot(rawDx, rawDy);
    // Gentle pointer acceleration so slow drags are precise and fast swipes cross the screen
    const accel = 1 + Math.min(speed / 18, 1.35);
    const dx = Math.round(rawDx * sensitivity * accel);
    const dy = Math.round(rawDy * sensitivity * accel);
    if (dx !== 0 || dy !== 0) {
      send({ type: "mouse_move", dx, dy });
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const count = e.touches.length;
    if (count === 1 && touchCountPeakRef.current === 0) {
      const t = e.touches[0];
      touchStartTimeRef.current = Date.now();
      touchCountPeakRef.current = 1;
      totalMoveRef.current = 0;
      longPressTriggeredRef.current = false;
      lastSingleRef.current = { x: t.clientX, y: t.clientY };
      lastTwoMidRef.current = null;

      clearLongPress();
      longPressTimerRef.current = window.setTimeout(() => {
        if (touchCountPeakRef.current === 1 && totalMoveRef.current < TAP_MAX_MOVE_PX) {
          longPressTriggeredRef.current = true;
          triggerHaptic(24);
          send({ type: "mouse_click", button: "right", action: "click" });
          setGestureHint("Right click");
        }
      }, LONG_PRESS_MS);
    } else if (count >= 2) {
      clearLongPress();
      touchCountPeakRef.current = Math.max(touchCountPeakRef.current, count);
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      lastTwoMidRef.current = {
        x: (t0.clientX + t1.clientX) / 2,
        y: (t0.clientY + t1.clientY) / 2,
      };
      lastSingleRef.current = null;
      scrollAccumYRef.current = 0;
      scrollAccumXRef.current = 0;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 1 && touchCountPeakRef.current === 1) {
      const t = e.touches[0];
      const prev = lastSingleRef.current;
      if (prev) {
        const dx = t.clientX - prev.x;
        const dy = t.clientY - prev.y;
        totalMoveRef.current += Math.hypot(dx, dy);
        if (totalMoveRef.current >= TAP_MAX_MOVE_PX) {
          clearLongPress();
        }
        emitMove(dx, dy);
      }
      lastSingleRef.current = { x: t.clientX, y: t.clientY };
    } else if (e.touches.length >= 2) {
      clearLongPress();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const mid = {
        x: (t0.clientX + t1.clientX) / 2,
        y: (t0.clientY + t1.clientY) / 2,
      };
      const prev = lastTwoMidRef.current;
      if (prev) {
        const dx = mid.x - prev.x;
        const dy = mid.y - prev.y;
        totalMoveRef.current += Math.hypot(dx, dy);
        scrollAccumYRef.current += dy;
        scrollAccumXRef.current += dx;

        const stepsY = Math.trunc(scrollAccumYRef.current / SCROLL_STEP_PX);
        const stepsX = Math.trunc(scrollAccumXRef.current / SCROLL_STEP_PX);
        if (stepsY !== 0 || stepsX !== 0) {
          scrollAccumYRef.current -= stepsY * SCROLL_STEP_PX;
          scrollAccumXRef.current -= stepsX * SCROLL_STEP_PX;
          const dir = naturalScroll ? 1 : -1;
          send({ type: "scroll", dx: stepsX * dir, dy: stepsY * dir });
        }
      }
      lastTwoMidRef.current = mid;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length > 0) {
      return;
    }
    clearLongPress();
    const duration = Date.now() - touchStartTimeRef.current;
    const peak = touchCountPeakRef.current;
    const moved = totalMoveRef.current;

    if (!longPressTriggeredRef.current) {
      if (
        tapToClick &&
        peak === 1 &&
        duration <= TAP_MAX_MS &&
        moved <= TAP_MAX_MOVE_PX
      ) {
        triggerHaptic(10);
        send({ type: "mouse_click", button: "left", action: "click" });
        setGestureHint("Left click");
      } else if (
        peak === 2 &&
        duration <= TWO_FINGER_TAP_MAX_MS &&
        moved <= TWO_FINGER_TAP_MAX_MOVE_PX
      ) {
        triggerHaptic(16);
        send({ type: "mouse_click", button: "right", action: "click" });
        setGestureHint("Right click");
      }
    }

    touchCountPeakRef.current = 0;
    lastSingleRef.current = null;
    lastTwoMidRef.current = null;
    longPressTriggeredRef.current = false;
  };

  // Desktop mouse fallback for testing in browser
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    mouseDraggingRef.current = true;
    lastMouseRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!mouseDraggingRef.current || !lastMouseRef.current) return;
    const dx = e.clientX - lastMouseRef.current.x;
    const dy = e.clientY - lastMouseRef.current.y;
    lastMouseRef.current = { x: e.clientX, y: e.clientY };
    emitMove(dx, dy);
  };

  const handleMouseUp = () => {
    mouseDraggingRef.current = false;
    lastMouseRef.current = null;
  };

  return (
    <section
      aria-label="Trackpad tab"
      className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden"
    >
      {/* Large edge-to-edge Touch Trackpad Surface filling all available space */}
      <div
        role="application"
        aria-label="Touch trackpad surface"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        style={{ touchAction: "none" }}
        className={`relative flex min-h-[240px] w-full flex-1 flex-col items-center justify-center rounded-2xl border select-none transition-colors ${
          dragLock
            ? "border-emerald-500/60 bg-emerald-950/20"
            : "border-zinc-800 bg-zinc-900/75"
        }`}
      >
        {onSetFullscreen && (
          <button
            type="button"
            aria-pressed={isFullscreen}
            aria-label={isFullscreen ? "Exit fullscreen trackpad" : "Expand trackpad full screen"}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic(10);
              onSetFullscreen(!isFullscreen);
            }}
            className={`absolute top-2.5 right-2.5 z-10 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold active:scale-95 ${
              isFullscreen
                ? "border-emerald-500/50 bg-emerald-600/20 text-emerald-200"
                : "border-zinc-700/80 bg-zinc-950/80 text-zinc-300"
            }`}
          >
            {isFullscreen ? "✕ Exit Full" : "⛶ Full Screen"}
          </button>
        )}

        <div className="pointer-events-none flex flex-col items-center px-4 text-center opacity-50">
          <span className="text-4xl text-zinc-500">⌖</span>
          <p className="mt-2 text-xs font-medium text-zinc-300">{gestureHint}</p>
          <p className="mt-1 text-[11px] text-zinc-500">
            1-finger drag · Tap to click · 2-finger scroll or right click
          </p>
        </div>
      </div>

      {/* All Trackpad Controls neatly anchored at the bottom */}
      <div className="flex shrink-0 flex-col gap-2">
        {/* Dedicated Left & Right click buttons */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              triggerHaptic(12);
              send({ type: "mouse_click", button: "left", action: "down" });
            }}
            onPointerUp={(e) => {
              e.preventDefault();
              if (!dragLock) {
                send({ type: "mouse_click", button: "left", action: "up" });
              }
            }}
            onPointerCancel={() => {
              if (!dragLock) {
                send({ type: "mouse_click", button: "left", action: "up" });
              }
            }}
            className="flex h-13 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-sm font-semibold text-zinc-100 select-none active:scale-[0.98] active:bg-zinc-700"
          >
            Left Click
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(14);
              send({ type: "mouse_click", button: "right", action: "click" });
              setGestureHint("Right click");
            }}
            className="flex h-13 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-sm font-semibold text-zinc-100 select-none active:scale-[0.98] active:bg-zinc-700"
          >
            Right Click
          </button>
        </div>

        {/* Bottom bar: Speed slider + Drag Lock */}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-2">
          <label className="flex flex-1 items-center gap-2 text-xs text-zinc-400">
            <span className="shrink-0">Speed</span>
            <input
              type="range"
              aria-label="Trackpad speed"
              min={0.6}
              max={3.4}
              step={0.2}
              value={sensitivity}
              onChange={(e) => updateSensitivity(Number(e.target.value))}
              className="h-1.5 flex-1 accent-emerald-500"
            />
            <span className="w-8 text-right font-mono text-zinc-300">
              {sensitivity.toFixed(1)}x
            </span>
          </label>

          <button
            type="button"
            aria-pressed={dragLock}
            onClick={toggleDragLock}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors active:scale-95 ${
              dragLock
                ? "border-emerald-400 bg-emerald-600 text-white"
                : "border-zinc-700 bg-zinc-800 text-zinc-200"
            }`}
          >
            {dragLock ? "Dragging…" : "Drag Lock"}
          </button>
        </div>
      </div>
    </section>
  );
}
