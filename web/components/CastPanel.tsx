"use client";

import { useEffect, useRef, useState } from "react";
import type { CastStatus, ClientMessage } from "@/lib/protocol";
import { triggerHaptic } from "@/lib/settings";
import { getAgentHttpBaseUrl } from "@/lib/socket";

interface CastPanelProps {
  send: (msg: ClientMessage) => boolean;
  sessionToken: string | null;
  castStatus: CastStatus | null;
  activeCastFile: File | null;
  onRegisterCastFile: (sessionId: string | null, file: File | null) => void;
}

function formatTime(seconds: number | undefined): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatFileSize(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function CastPanel({
  send,
  sessionToken,
  castStatus,
  activeCastFile,
  onRegisterCastFile,
}: CastPanelProps) {
  const [starting, setStarting] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);
  const [showPhoneMirror, setShowPhoneMirror] = useState(false);
  const [phoneAudioMuted, setPhoneAudioMuted] = useState(true);
  const [videoUrlInput, setVideoUrlInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const phoneVideoRef = useRef<HTMLVideoElement | null>(null);

  // Attach/revoke local phone preview object URL cleanly without setState in effect
  useEffect(() => {
    const vid = phoneVideoRef.current;
    if (!showPhoneMirror || !activeCastFile || !vid) return;
    const objUrl = URL.createObjectURL(activeCastFile);
    vid.src = objUrl;
    vid.muted = phoneAudioMuted;
    if (castStatus?.current_time && Number.isFinite(castStatus.current_time)) {
      vid.currentTime = castStatus.current_time;
    }
    if (castStatus?.playing) {
      void vid.play().catch(() => {});
    }
    return () => {
      vid.pause();
      vid.removeAttribute("src");
      vid.load();
      URL.revokeObjectURL(objUrl);
    };
    // Intentionally recreate object URL only when mirror toggle or selected file changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPhoneMirror, activeCastFile]);

  // Keep phone mirror video synced when laptop playback state changes
  useEffect(() => {
    const vid = phoneVideoRef.current;
    if (!showPhoneMirror || !vid || !castStatus?.active) return;
    vid.muted = phoneAudioMuted;
    if (
      typeof castStatus.current_time === "number" &&
      Math.abs(vid.currentTime - castStatus.current_time) > 1.8
    ) {
      vid.currentTime = castStatus.current_time;
    }
    if (castStatus.playing && vid.paused) {
      void vid.play().catch(() => {});
    } else if (!castStatus.playing && !vid.paused) {
      vid.pause();
    }
  }, [
    showPhoneMirror,
    phoneAudioMuted,
    castStatus?.active,
    castStatus?.playing,
    castStatus?.current_time,
  ]);

  const startCastingFile = async (file: File) => {
    if (!sessionToken) {
      setIsError(true);
      setStatusNotice("Not authenticated. Reconnect first.");
      return;
    }
    setStarting(true);
    setIsError(false);
    setStatusNotice(`Opening "${file.name}" on laptop Cinema Player…`);
    triggerHaptic(14);

    try {
      const resp = await fetch(`${getAgentHttpBaseUrl()}/api/cast/start`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sessionToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          filename: file.name,
          size: file.size,
          mime_type: file.type || "video/mp4",
          open_player: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok || !data.session_id) {
        setIsError(true);
        setStatusNotice(data?.message || "Could not start movie cast.");
        return;
      }
      onRegisterCastFile(data.session_id, file);
      setIsError(false);
      setStatusNotice(
        `Streaming "${file.name}" directly from phone (0 MB used on laptop disk).`,
      );
    } catch {
      setIsError(true);
      setStatusNotice("Network error while starting movie cast.");
    } finally {
      setStarting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void startCastingFile(file);
  };

  const handleStopCast = async () => {
    triggerHaptic(14);
    setShowPhoneMirror(false);
    onRegisterCastFile(null, null);
    send({ type: "cast_stop" });
    setIsError(false);
    setStatusNotice("Stopped casting movie.");
  };

  const sendCastControl = (
    action: "play" | "pause" | "toggle" | "seek" | "seek_by" | "volume" | "mute" | "fullscreen",
    value?: number,
    muted?: boolean,
  ) => {
    triggerHaptic(10);
    send({ type: "cast_control", action, value, muted });

    // Mirror control immediately on phone preview when enabled
    const vid = phoneVideoRef.current;
    if (showPhoneMirror && vid) {
      if (action === "play") void vid.play().catch(() => {});
      else if (action === "pause") vid.pause();
      else if (action === "toggle") {
        if (vid.paused) void vid.play().catch(() => {});
        else vid.pause();
      } else if (action === "seek" && typeof value === "number") {
        vid.currentTime = Math.max(0, value);
      } else if (action === "seek_by" && typeof value === "number") {
        vid.currentTime = Math.max(0, (vid.currentTime || 0) + value);
      }
    }
  };

  const handleCastLink = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = videoUrlInput.trim();
    if (!cleaned) return;
    triggerHaptic(12);
    send({ type: "open_url", url: cleaned });
    setIsError(false);
    setStatusNotice(`Opened video link on laptop browser.`);
    setVideoUrlInput("");
  };

  const isCasting = Boolean(castStatus?.active);
  const duration = castStatus?.duration ?? 0;
  const currentTime = castStatus?.current_time ?? 0;
  const volumePct = Math.round((castStatus?.volume ?? 1) * 100);

  return (
    <div className="flex flex-col gap-3">
      {/* Zero-Disk Movie Cast from Phone */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">
            🎬 Movie Cast (0 MB Laptop Disk)
          </span>
          {isCasting && (
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
              {castStatus?.player_connected ? "Live on Laptop" : "Opening…"}
            </span>
          )}
        </div>

        <p className="mt-1 text-xs leading-relaxed text-zinc-400">
          Pick any movie on your phone (MP4, WebM, MOV) and stream it straight to
          your laptop screen with sound over Wi-Fi—nothing is saved to your
          laptop&apos;s hard drive.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/*"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={starting}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-sm font-semibold text-white active:scale-[0.98] active:bg-emerald-500 disabled:opacity-50"
          >
            <span>{starting ? "Starting…" : isCasting ? "🎞 Pick Another Movie" : "🎬 Pick Movie on Phone"}</span>
          </button>

          {isCasting && (
            <button
              type="button"
              onClick={handleStopCast}
              className="h-11 shrink-0 rounded-xl border border-red-500/40 bg-red-500/15 px-3 text-xs font-semibold text-red-200 active:scale-95 active:bg-red-500/25"
            >
              ⏹ Stop
            </button>
          )}
        </div>

        {statusNotice && (
          <p
            role="status"
            className={`mt-2.5 rounded-xl border px-3 py-2 text-xs ${
              isError
                ? "border-red-500/30 bg-red-500/10 text-red-200"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
            }`}
          >
            {statusNotice}
          </p>
        )}

        {/* Active Playback Remote & Optional Dual-Screen Mirror */}
        {isCasting && (
          <div className="mt-3 flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-zinc-100">
                  {castStatus?.filename || "Phone Video"}
                </p>
                <p className="text-[11px] text-zinc-400">
                  {formatFileSize(castStatus?.size)} · Keep this tab open while streaming
                </p>
              </div>
              <button
                type="button"
                onClick={() => sendCastControl("fullscreen")}
                className="h-9 shrink-0 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-200 active:bg-zinc-800"
              >
                ⛶ Fullscreen
              </button>
            </div>

            {/* Seek progress bar */}
            <div className="flex flex-col gap-1">
              <input
                type="range"
                aria-label="Movie seek position"
                min={0}
                max={duration > 0 ? Math.floor(duration) : 100}
                value={Math.min(Math.floor(currentTime), duration > 0 ? Math.floor(duration) : 100)}
                disabled={duration <= 0}
                onChange={(e) => sendCastControl("seek", Number(e.target.value))}
                className="h-2 w-full cursor-pointer accent-emerald-500"
              />
              <div className="flex justify-between font-mono text-[11px] text-zinc-400">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(duration)}</span>
              </div>
            </div>

            {/* Transport buttons */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => sendCastControl("seek_by", -10)}
                className="h-11 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
              >
                ⏪ -10s
              </button>
              <button
                type="button"
                onClick={() => sendCastControl("toggle")}
                className="h-11 rounded-xl bg-emerald-600 text-sm font-semibold text-white active:scale-95 active:bg-emerald-500"
              >
                {castStatus?.playing ? "⏸ Pause" : "▶ Play"}
              </button>
              <button
                type="button"
                onClick={() => sendCastControl("seek_by", 10)}
                className="h-11 rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 active:scale-95 active:bg-zinc-800"
              >
                ⏩ +10s
              </button>
            </div>

            {/* Laptop player volume */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => sendCastControl("mute", undefined, !castStatus?.muted)}
                className="h-9 shrink-0 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-semibold text-zinc-200 active:bg-zinc-800"
              >
                {castStatus?.muted ? "🔇 Muted" : `🔊 ${volumePct}%`}
              </button>
              <input
                type="range"
                aria-label="Laptop player volume"
                min={0}
                max={100}
                value={volumePct}
                onChange={(e) => sendCastControl("volume", Number(e.target.value) / 100)}
                className="h-2 flex-1 cursor-pointer accent-emerald-500"
              />
            </div>

            {/* Dual-Screen Sync toggle: Watch on phone + reflected on laptop */}
            {activeCastFile && (
              <div className="border-t border-zinc-800 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-zinc-300">
                    <input
                      type="checkbox"
                      checked={showPhoneMirror}
                      onChange={(e) => setShowPhoneMirror(e.target.checked)}
                      className="h-4 w-4 rounded border-zinc-700 bg-zinc-900 accent-emerald-500"
                    />
                    Also show video on phone (Dual Mirror)
                  </label>
                  {showPhoneMirror && (
                    <button
                      type="button"
                      onClick={() => setPhoneAudioMuted((prev) => !prev)}
                      className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300"
                    >
                      {phoneAudioMuted ? "🔇 Phone Muted" : "🔊 Phone Audio"}
                    </button>
                  )}
                </div>

                {showPhoneMirror && (
                  <video
                    ref={phoneVideoRef}
                    playsInline
                    muted={phoneAudioMuted}
                    controls
                    className="mt-2 max-h-48 w-full rounded-xl border border-zinc-800 bg-black"
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cast Movie / YouTube Link to Laptop */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5">
        <span className="text-xs font-semibold tracking-wide text-zinc-300 uppercase">
          🌐 Cast Web Movie / YouTube Link
        </span>
        <p className="mt-1 text-xs text-zinc-400">
          Watching online? Paste any YouTube or streaming link to open it
          straight on your laptop screen.
        </p>
        <form onSubmit={handleCastLink} className="mt-2.5 flex gap-2">
          <input
            type="url"
            value={videoUrlInput}
            onChange={(e) => setVideoUrlInput(e.target.value)}
            placeholder="https://youtube.com/watch?v=..."
            className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none select-text"
          />
          <button
            type="submit"
            disabled={!videoUrlInput.trim()}
            className="h-10 shrink-0 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white active:scale-95 disabled:bg-zinc-800 disabled:text-zinc-500"
          >
            Open
          </button>
        </form>
      </div>
    </div>
  );
}
