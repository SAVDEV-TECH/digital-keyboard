"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AudioStatus,
  CastStatus,
  ClientMessage,
  LaptopStatus,
  ServerMessage,
  SystemAction,
  TimerStatus,
} from "./protocol";

const TOKEN_STORAGE_KEY = "digital_keyboard_session_token";
const REMEMBERED_STORAGE_KEY = "digital_keyboard_session_remembered";
const DEVICE_NAME_STORAGE_KEY = "digital_keyboard_device_name";
const PING_INTERVAL_MS = 10_000;
const PONG_TIMEOUT_MS = 6_000;
const BASE_RECONNECT_MS = 1_000;
const MAX_RECONNECT_MS = 5_000;

export type ConnectionStatus =
  | "connecting"
  | "needs_pin"
  | "connected"
  | "reconnecting"
  | "disconnected";

export interface ClipboardSyncFeedback {
  ok: boolean;
  message: string;
  at: number;
}

export interface SystemFeedback {
  action: SystemAction;
  ok: boolean;
  message: string;
  brightness?: number | null;
  at: number;
}

export interface LaunchFeedback {
  ok: boolean;
  message: string;
  at: number;
}

export interface SubmitPinOptions {
  remember?: boolean;
  deviceName?: string;
}

export interface AgentSocketState {
  status: ConnectionStatus;
  hasPairedOnce: boolean;
  hasSavedToken: boolean;
  sessionToken: string | null;
  isEncrypted: boolean;
  remembered: boolean;
  deviceName: string;
  hostname: string;
  agentVersion: string | null;
  latencyMs: number | null;
  authError: string | null;
  attemptsLeft: number | null;
  retryAfter: number;
  notice: string | null;
  isAuthenticating: boolean;
  laptopClipboard: string | null;
  clipboardUpdatedAt: number | null;
  clipboardFeedback: ClipboardSyncFeedback | null;
  systemFeedback: SystemFeedback | null;
  launchFeedback: LaunchFeedback | null;
  laptopStatus: LaptopStatus | null;
  audioStatus: AudioStatus | null;
  timerStatus: TimerStatus | null;
  castStatus: CastStatus | null;
  activeCastFile: File | null;
  registerCastFile: (sessionId: string | null, file: File | null) => void;
  submitPin: (pin: string, options?: SubmitPinOptions) => void;
  send: (msg: ClientMessage) => boolean;
  disconnect: () => void;
  forgetSavedSession: () => void;
  reconnect: () => void;
}

function getWebSocketUrl(): string {
  const devOverride = process.env.NEXT_PUBLIC_AGENT_WS;
  if (devOverride && devOverride.trim().length > 0) {
    return devOverride.trim();
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

export function getAgentHttpBaseUrl(): string {
  const devOverride = process.env.NEXT_PUBLIC_AGENT_WS;
  if (devOverride && devOverride.trim().length > 0) {
    try {
      const parsed = new URL(devOverride.trim());
      const proto = parsed.protocol === "wss:" ? "https:" : "http:";
      return `${proto}//${parsed.host}`;
    } catch {
      return "";
    }
  }
  return "";
}

export function detectDefaultDeviceName(): string {
  if (typeof navigator === "undefined") {
    return "Phone";
  }
  const ua = navigator.userAgent || "";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua)) return "iPad";
  if (/Pixel/i.test(ua)) return "Pixel Phone";
  if (/Samsung|SM-/i.test(ua)) return "Galaxy Phone";
  if (/Android/i.test(ua)) return "Android Phone";
  return "Phone";
}

function loadStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function loadStoredRemembered(): boolean {
  try {
    return window.localStorage.getItem(REMEMBERED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function loadStoredDeviceName(): string {
  try {
    const saved = window.localStorage.getItem(DEVICE_NAME_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim().slice(0, 48);
    }
  } catch {
    // Ignore storage errors
  }
  return detectDefaultDeviceName();
}

function saveStoredToken(token: string, remembered: boolean): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    window.localStorage.setItem(REMEMBERED_STORAGE_KEY, remembered ? "1" : "0");
  } catch {
    // Ignore storage errors in private browsing
  }
}

function saveStoredDeviceName(name: string): void {
  try {
    const cleaned = name.trim().slice(0, 48);
    if (cleaned) {
      window.localStorage.setItem(DEVICE_NAME_STORAGE_KEY, cleaned);
    }
  } catch {
    // Ignore storage errors
  }
}

function clearStoredToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(REMEMBERED_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function useAgentSocket(options?: {
  onConnectionLost?: () => void;
}): AgentSocketState {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [hasPairedOnce, setHasPairedOnce] = useState<boolean>(false);
  const [hasSavedToken, setHasSavedToken] = useState<boolean>(false);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isEncrypted, setIsEncrypted] = useState<boolean>(false);
  const [remembered, setRemembered] = useState<boolean>(false);
  const [deviceName, setDeviceName] = useState<string>("Phone");
  const [hostname, setHostname] = useState<string>("");
  const [agentVersion, setAgentVersion] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null);
  const [retryAfter, setRetryAfter] = useState<number>(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);
  const [laptopClipboard, setLaptopClipboard] = useState<string | null>(null);
  const [clipboardUpdatedAt, setClipboardUpdatedAt] = useState<number | null>(null);
  const [clipboardFeedback, setClipboardFeedback] =
    useState<ClipboardSyncFeedback | null>(null);
  const [systemFeedback, setSystemFeedback] = useState<SystemFeedback | null>(null);
  const [launchFeedback, setLaunchFeedback] = useState<LaunchFeedback | null>(null);
  const [laptopStatus, setLaptopStatus] = useState<LaptopStatus | null>(null);
  const [audioStatus, setAudioStatus] = useState<AudioStatus | null>(null);
  const [timerStatus, setTimerStatus] = useState<TimerStatus | null>(null);
  const [castStatus, setCastStatus] = useState<CastStatus | null>(null);
  const [activeCastFile, setActiveCastFile] = useState<File | null>(null);

  const sessionTokenRef = useRef<string | null>(null);
  const castFileRef = useRef<{ sessionId: string; file: File } | null>(null);

  const registerCastFile = useCallback((sessionId: string | null, file: File | null) => {
    if (sessionId && file) {
      castFileRef.current = { sessionId, file };
      setActiveCastFile(file);
    } else {
      castFileRef.current = null;
      setActiveCastFile(null);
    }
  }, []);

  const onConnectionLostRef = useRef(options?.onConnectionLost);
  useEffect(() => {
    onConnectionLostRef.current = options?.onConnectionLost;
  }, [options?.onConnectionLost]);

  const wsRef = useRef<WebSocket | null>(null);
  const authenticatedRef = useRef<boolean>(false);
  const rememberedRef = useRef<boolean>(false);
  const manualDisconnectRef = useRef<boolean>(false);
  const reconnectAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const pongTimerRef = useRef<number | null>(null);
  const lastPingSentAtRef = useRef<number | null>(null);
  const pendingAuthRef = useRef<{
    pin: string;
    remember: boolean;
    deviceName: string;
  } | null>(null);
  const openSocketRef = useRef<() => void>(() => {});

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (pongTimerRef.current !== null) {
      window.clearTimeout(pongTimerRef.current);
      pongTimerRef.current = null;
    }
  }, []);

  const sendPingNow = useCallback((ws: WebSocket) => {
    if (ws.readyState !== WebSocket.OPEN || !authenticatedRef.current) {
      return;
    }
    try {
      lastPingSentAtRef.current = performance.now();
      ws.send(JSON.stringify({ type: "ping" }));
    } catch {
      return;
    }
    if (pongTimerRef.current !== null) {
      window.clearTimeout(pongTimerRef.current);
    }
    pongTimerRef.current = window.setTimeout(() => {
      if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
        ws.close(4000, "Ping timeout");
      }
    }, PONG_TIMEOUT_MS);
  }, []);

  const startHeartbeat = useCallback(
    (ws: WebSocket) => {
      if (pingTimerRef.current !== null) {
        window.clearInterval(pingTimerRef.current);
      }
      sendPingNow(ws);
      pingTimerRef.current = window.setInterval(() => {
        sendPingNow(ws);
      }, PING_INTERVAL_MS);
    },
    [sendPingNow],
  );

  const closeCurrentSocket = useCallback(() => {
    const existing = wsRef.current;
    wsRef.current = null;
    authenticatedRef.current = false;
    if (existing) {
      existing.onopen = null;
      existing.onmessage = null;
      existing.onerror = null;
      existing.onclose = null;
      if (
        existing.readyState === WebSocket.OPEN ||
        existing.readyState === WebSocket.CONNECTING
      ) {
        try {
          existing.close();
        } catch {
          // Ignore close errors
        }
      }
    }
  }, []);

  const scheduleReconnect = useCallback(() => {
    if (manualDisconnectRef.current) {
      return;
    }
    if (reconnectTimerRef.current !== null) {
      return;
    }
    const attempt = reconnectAttemptRef.current;
    const delay = Math.min(
      BASE_RECONNECT_MS * Math.pow(1.6, attempt),
      MAX_RECONNECT_MS,
    );
    reconnectAttemptRef.current = attempt + 1;
    setStatus("reconnecting");
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      openSocketRef.current();
    }, delay);
  }, []);

  const openSocket = useCallback(() => {
    clearTimers();
    closeCurrentSocket();
    manualDisconnectRef.current = false;

    const url = getWebSocketUrl();

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      window.setTimeout(() => scheduleReconnect(), 0);
      return;
    }

    wsRef.current = ws;

    ws.onopen = () => {
      if (wsRef.current !== ws) {
        ws.close();
        return;
      }
      reconnectAttemptRef.current = 0;

      const queuedAuth = pendingAuthRef.current;
      const storedToken = loadStoredToken();
      const storedName = loadStoredDeviceName();
      setIsEncrypted(url.startsWith("wss://"));
      setDeviceName(storedName);
      setHasSavedToken(Boolean(storedToken));
      rememberedRef.current = loadStoredRemembered();
      setRemembered(rememberedRef.current);

      if (queuedAuth) {
        pendingAuthRef.current = null;
        setIsAuthenticating(true);
        ws.send(
          JSON.stringify({
            type: "auth",
            pin: queuedAuth.pin,
            remember: queuedAuth.remember,
            device_name: queuedAuth.deviceName,
          }),
        );
      } else if (storedToken) {
        setIsAuthenticating(true);
        ws.send(
          JSON.stringify({
            type: "auth",
            token: storedToken,
            device_name: storedName,
          }),
        );
      } else {
        setIsAuthenticating(false);
        setHasPairedOnce(false);
        setStatus("needs_pin");
      }
    };

    ws.onmessage = (event) => {
      if (wsRef.current !== ws) {
        return;
      }

      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }

      if (msg.type === "pong") {
        if (pongTimerRef.current !== null) {
          window.clearTimeout(pongTimerRef.current);
          pongTimerRef.current = null;
        }
        if (lastPingSentAtRef.current !== null) {
          const rtt = Math.max(
            1,
            Math.round(performance.now() - lastPingSentAtRef.current),
          );
          setLatencyMs(rtt);
          lastPingSentAtRef.current = null;
        }
        return;
      }

      if (msg.type === "clipboard") {
        setLaptopClipboard(msg.value);
        setClipboardUpdatedAt(Date.now());
        return;
      }

      if (msg.type === "clipboard_result") {
        setClipboardFeedback({
          ok: msg.ok,
          message: msg.ok
            ? "Sent to laptop clipboard."
            : msg.message || "Could not update laptop clipboard.",
          at: Date.now(),
        });
        return;
      }

      if (msg.type === "system_result") {
        setSystemFeedback({
          action: msg.action,
          ok: msg.ok,
          message: msg.message,
          brightness: msg.brightness,
          at: Date.now(),
        });
        return;
      }

      if (msg.type === "launch_result") {
        setLaunchFeedback({
          ok: msg.ok,
          message: msg.message,
          at: Date.now(),
        });
        return;
      }

      if (msg.type === "laptop_status") {
        setLaptopStatus({
          battery_percent: msg.battery_percent,
          charging: msg.charging,
          ram_percent: msg.ram_percent,
          ram_used_gb: msg.ram_used_gb,
          ram_total_gb: msg.ram_total_gb,
          cpu_percent: msg.cpu_percent,
          active_window: msg.active_window,
        });
        return;
      }

      if (msg.type === "audio_status") {
        setAudioStatus({
          ok: msg.ok,
          volume: msg.volume,
          muted: msg.muted,
          message: msg.message,
        });
        return;
      }

      if (msg.type === "timer_status") {
        setTimerStatus({
          active: msg.active,
          action: msg.action,
          remaining_seconds: msg.remaining_seconds,
          message: msg.message,
          synced_at: Date.now(),
        });
        return;
      }

      if (msg.type === "cast_status") {
        setCastStatus({
          active: msg.active,
          session_id: msg.session_id,
          filename: msg.filename,
          size: msg.size,
          mime_type: msg.mime_type,
          playing: msg.playing,
          current_time: msg.current_time,
          duration: msg.duration,
          volume: msg.volume,
          muted: msg.muted,
          player_connected: msg.player_connected,
        });
        if (!msg.active) {
          castFileRef.current = null;
          setActiveCastFile(null);
        }
        return;
      }

      if (msg.type === "cast_chunk_request") {
        const current = castFileRef.current;
        const tok = sessionTokenRef.current;
        if (!current || current.sessionId !== msg.session_id || !tok) {
          return;
        }
        const blob = current.file.slice(msg.start, msg.end + 1);
        const url = `${getAgentHttpBaseUrl()}/api/cast/${encodeURIComponent(
          msg.session_id,
        )}/chunk/${encodeURIComponent(msg.req_id)}`;
        void fetch(url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tok}`,
            "Content-Type": "application/octet-stream",
          },
          body: blob,
        }).catch(() => {
          // Ignore aborted chunk uploads if user skipped or stopped casting
        });
        return;
      }

      if (msg.type === "auth_result") {
        setIsAuthenticating(false);
        if (msg.ok) {
          const isRemembered = Boolean(msg.remembered);
          authenticatedRef.current = true;
          rememberedRef.current = isRemembered;
          sessionTokenRef.current = msg.token;
          saveStoredToken(msg.token, isRemembered);
          if (msg.device_name) {
            saveStoredDeviceName(msg.device_name);
            setDeviceName(msg.device_name);
          }
          setSessionToken(msg.token);
          setHasSavedToken(true);
          setRemembered(isRemembered);
          setHostname(msg.hostname);
          setAgentVersion(msg.agent_version ?? null);
          setHasPairedOnce(true);
          setAuthError(null);
          setAttemptsLeft(null);
          setRetryAfter(0);
          setNotice(null);
          setStatus("connected");
          startHeartbeat(ws);
          try {
            ws.send(JSON.stringify({ type: "status_get" }));
            ws.send(JSON.stringify({ type: "timer_get" }));
            ws.send(JSON.stringify({ type: "cast_status_get" }));
          } catch {
            // Ignore initial query failure
          }
        } else {
          authenticatedRef.current = false;
          sessionTokenRef.current = null;
          setSessionToken(null);
          setLatencyMs(null);
          setHasPairedOnce(false);
          setStatus("needs_pin");
          if (msg.reason === "invalid_token") {
            clearStoredToken();
            rememberedRef.current = false;
            setHasSavedToken(false);
            setRemembered(false);
            setAuthError(null);
            setAttemptsLeft(null);
          } else if (msg.reason === "locked") {
            setAttemptsLeft(0);
            setRetryAfter(msg.retry_after ?? 60);
            setAuthError("Too many wrong PINs. Pairing is temporarily locked.");
          } else {
            setAttemptsLeft(msg.attempts_left ?? null);
            setAuthError("Incorrect PIN. Check the laptop window and try again.");
          }
        }
        return;
      }

      if (msg.type === "notice") {
        if (msg.code === "kicked" || msg.code === "agent_disconnect") {
          if (!rememberedRef.current) {
            clearStoredToken();
            setHasSavedToken(false);
          }
          manualDisconnectRef.current = true;
          authenticatedRef.current = false;
          setSessionToken(null);
          setLatencyMs(null);
          setHasPairedOnce(false);
          setNotice(msg.message);
          setStatus("disconnected");
          onConnectionLostRef.current?.();
        }
      }
    };

    ws.onerror = () => {
      // onclose handles cleanup and reconnect
    };

    ws.onclose = (ev) => {
      if (wsRef.current !== ws) {
        return;
      }
      const wasAuth = authenticatedRef.current;
      wsRef.current = null;
      authenticatedRef.current = false;
      setIsAuthenticating(false);
      setLatencyMs(null);
      clearTimers();

      if (wasAuth) {
        onConnectionLostRef.current?.();
      }

      if (ev.code === 4001 || ev.code === 4002 || manualDisconnectRef.current) {
        setHasPairedOnce(false);
        setStatus("disconnected");
        return;
      }

      scheduleReconnect();
    };
  }, [clearTimers, closeCurrentSocket, scheduleReconnect, startHeartbeat]);

  useEffect(() => {
    openSocketRef.current = openSocket;
  }, [openSocket]);

  useEffect(() => {
    openSocket();

    const handleVisibility = () => {
      if (document.visibilityState !== "visible" || manualDisconnectRef.current) {
        return;
      }
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        openSocketRef.current();
      } else if (ws.readyState === WebSocket.OPEN && authenticatedRef.current) {
        sendPingNow(ws);
      }
    };

    const handleOnline = () => {
      if (!manualDisconnectRef.current) {
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          openSocketRef.current();
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("online", handleOnline);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("online", handleOnline);
      manualDisconnectRef.current = true;
      clearTimers();
      closeCurrentSocket();
    };
  }, [clearTimers, closeCurrentSocket, openSocket, sendPingNow]);

  useEffect(() => {
    if (retryAfter <= 0) {
      return;
    }
    const id = window.setInterval(() => {
      setRetryAfter((prev) => {
        if (prev <= 1) {
          setAuthError(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [retryAfter]);

  const submitPin = useCallback(
    (pin: string, opts?: SubmitPinOptions) => {
      const cleaned = pin.replace(/\D/g, "").slice(0, 6);
      if (cleaned.length !== 6) {
        setAuthError("Enter all 6 digits.");
        return;
      }
      const remember = opts?.remember ?? true;
      const chosenName = (opts?.deviceName || loadStoredDeviceName()).trim().slice(0, 48) || "Phone";
      saveStoredDeviceName(chosenName);
      setDeviceName(chosenName);
      setAuthError(null);
      setNotice(null);

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        setIsAuthenticating(true);
        ws.send(
          JSON.stringify({
            type: "auth",
            pin: cleaned,
            remember,
            device_name: chosenName,
          }),
        );
      } else {
        pendingAuthRef.current = { pin: cleaned, remember, deviceName: chosenName };
        setStatus("connecting");
        openSocket();
      }
    },
    [openSocket],
  );

  const send = useCallback((msg: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !authenticatedRef.current) {
      return false;
    }
    try {
      ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }, []);

  const disconnect = useCallback(() => {
    manualDisconnectRef.current = true;
    if (!rememberedRef.current) {
      clearStoredToken();
      setHasSavedToken(false);
    }
    clearTimers();
    closeCurrentSocket();
    setSessionToken(null);
    setLatencyMs(null);
    setHasPairedOnce(false);
    setNotice(
      rememberedRef.current
        ? "Disconnected. Tap Reconnect to pair again without entering the PIN."
        : "Disconnected.",
    );
    setStatus("disconnected");
    onConnectionLostRef.current?.();
  }, [clearTimers, closeCurrentSocket]);

  const forgetSavedSession = useCallback(() => {
    clearStoredToken();
    rememberedRef.current = false;
    setSessionToken(null);
    setLatencyMs(null);
    setHasSavedToken(false);
    setRemembered(false);
    setNotice(null);
    setAuthError(null);
    setStatus("connecting");
    openSocket();
  }, [openSocket]);

  const reconnect = useCallback(() => {
    setNotice(null);
    setAuthError(null);
    setStatus("connecting");
    openSocket();
  }, [openSocket]);

  return {
    status,
    hasPairedOnce,
    hasSavedToken,
    sessionToken,
    isEncrypted,
    remembered,
    deviceName,
    hostname,
    agentVersion,
    latencyMs,
    authError,
    attemptsLeft,
    retryAfter,
    notice,
    isAuthenticating,
    laptopClipboard,
    clipboardUpdatedAt,
    clipboardFeedback,
    systemFeedback,
    launchFeedback,
    laptopStatus,
    audioStatus,
    timerStatus,
    castStatus,
    activeCastFile,
    registerCastFile,
    submitPin,
    send,
    disconnect,
    forgetSavedSession,
    reconnect,
  };
}
