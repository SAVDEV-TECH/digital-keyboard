"use client";

import { useCallback, useEffect, useRef } from "react";

const INITIAL_DELAY_MS = 380;
const REPEAT_INTERVAL_MS = 83; // ~12 repeats per second

export function useRepeatAction(action: () => void, vibrateMs = 10) {
  const actionRef = useRef(action);
  const delayRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);

  useEffect(() => {
    actionRef.current = action;
  }, [action]);

  const stop = useCallback(() => {
    if (delayRef.current !== null) {
      window.clearTimeout(delayRef.current);
      delayRef.current = null;
    }
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      stop();
      if (vibrateMs > 0 && typeof navigator !== "undefined" && navigator.vibrate) {
        navigator.vibrate(vibrateMs);
      }
      actionRef.current();
      delayRef.current = window.setTimeout(() => {
        intervalRef.current = window.setInterval(() => {
          actionRef.current();
        }, REPEAT_INTERVAL_MS);
      }, INITIAL_DELAY_MS);
    },
    [stop, vibrateMs],
  );

  return {
    onPointerDown: start,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
  };
}
