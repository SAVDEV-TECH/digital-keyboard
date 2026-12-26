"use client";

import { useEffect, useRef } from "react";

/** Keep the phone screen awake while connected, where supported by the browser. */
export function useWakeLock(enabled: boolean): void {
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    let active = true;

    const releaseLock = async () => {
      const current = sentinelRef.current;
      sentinelRef.current = null;
      if (current && !current.released) {
        try {
          await current.release();
        } catch {
          // Ignore release errors
        }
      }
    };

    const requestLock = async () => {
      if (!active || !enabled) return;
      if (document.visibilityState !== "visible") return;
      if (!("wakeLock" in navigator) || !navigator.wakeLock) return;
      try {
        const sentinel = await navigator.wakeLock.request("screen");
        if (!active) {
          await sentinel.release();
          return;
        }
        sentinelRef.current = sentinel;
      } catch {
        // Wake Lock may be unavailable on HTTP local origins or battery saver
      }
    };

    if (enabled) {
      void requestLock();
    } else {
      void releaseLock();
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && enabled) {
        void requestLock();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void releaseLock();
    };
  }, [enabled]);
}
