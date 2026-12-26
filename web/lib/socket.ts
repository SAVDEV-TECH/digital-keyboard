"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, ServerMessage } from "./protocol";

const TOKEN_STORAGE_KEY = "digital_keyboard_session_token";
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

export interface AgentSocketState {
  status: ConnectionStatus;
  hasPairedOnce: boolean;
  hostname: string;
  authError: string | null;
  attemptsLeft: number | null;
  retryAfter: number;
  notice: string | null;
  isAuthenticating: boolean;
  submitPin: (pin: string) => void;
  send: (msg: ClientMessage) => boolean;
  disconnect: () => void;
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

function loadStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveStoredToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage errors in private browsing
  }
}

function clearStoredToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function useAgentSocket(options?: {
  onConnectionLost?: () => void;
}): AgentSocketState {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [hasPairedOnce, setHasPairedOnce] = useState<boolean>(false);
  const [hostname, setHostname] = useState<string>("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null);
  const [retryAfter, setRetryAfter] = useState<number>(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [isAuthenticating, setIsAuthenticating] = useState<boolean>(false);

  const onConnectionLostRef = useRef(options?.onConnectionLost);
  useEffect(() => {
    onConnectionLostRef.current = options?.onConnectionLost;
  }, [options?.onConnectionLost]);

  const wsRef = useRef<WebSocket | null>(null);
  const authenticatedRef = useRef<boolean>(false);
  const manualDisconnectRef = useRef<boolean>(false);
  const reconnectAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const pongTimerRef = useRef<number | null>(null);
  const pendingPinRef = useRef<string | null>(null);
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

  const startHeartbeat = useCallback((ws: WebSocket) => {
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
    }
    pingTimerRef.current = window.setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN || !authenticatedRef.current) {
        return;
      }
      try {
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
    }, PING_INTERVAL_MS);
  }, []);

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

        const queuedPin = pendingPinRef.current;
        const storedToken = loadStoredToken();

        if (queuedPin) {
          pendingPinRef.current = null;
          setIsAuthenticating(true);
          ws.send(JSON.stringify({ type: "auth", pin: queuedPin }));
        } else if (storedToken) {
          setIsAuthenticating(true);
          ws.send(JSON.stringify({ type: "auth", token: storedToken }));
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
          return;
        }

        if (msg.type === "auth_result") {
          setIsAuthenticating(false);
          if (msg.ok) {
            authenticatedRef.current = true;
            saveStoredToken(msg.token);
            setHostname(msg.hostname);
            setHasPairedOnce(true);
            setAuthError(null);
            setAttemptsLeft(null);
            setRetryAfter(0);
            setNotice(null);
            setStatus("connected");
            startHeartbeat(ws);
          } else {
            authenticatedRef.current = false;
            setHasPairedOnce(false);
            setStatus("needs_pin");
            if (msg.reason === "invalid_token") {
              clearStoredToken();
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
            clearStoredToken();
            manualDisconnectRef.current = true;
            authenticatedRef.current = false;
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
    },
    [clearTimers, closeCurrentSocket, scheduleReconnect, startHeartbeat],
  );

  useEffect(() => {
    openSocketRef.current = openSocket;
  }, [openSocket]);

  // Initial mount + visibility/online reconnection (prevents duplicate sockets)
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
        // Probe liveness immediately after phone unlock / app switch
        try {
          ws.send(JSON.stringify({ type: "ping" }));
        } catch {
          openSocketRef.current();
        }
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
  }, [clearTimers, closeCurrentSocket, openSocket]);

  // Tick down PIN lockout timer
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
    (pin: string) => {
      const cleaned = pin.replace(/\D/g, "").slice(0, 6);
      if (cleaned.length !== 6) {
        setAuthError("Enter all 6 digits.");
        return;
      }
      setAuthError(null);
      setNotice(null);

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        setIsAuthenticating(true);
        ws.send(JSON.stringify({ type: "auth", pin: cleaned }));
      } else {
        pendingPinRef.current = cleaned;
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
    clearStoredToken();
    clearTimers();
    closeCurrentSocket();
    setHasPairedOnce(false);
    setNotice("Disconnected.");
    setStatus("disconnected");
    onConnectionLostRef.current?.();
  }, [clearTimers, closeCurrentSocket]);

  const reconnect = useCallback(() => {
    setNotice(null);
    setAuthError(null);
    setStatus("connecting");
    openSocket();
  }, [openSocket]);

  return {
    status,
    hasPairedOnce,
    hostname,
    authError,
    attemptsLeft,
    retryAfter,
    notice,
    isAuthenticating,
    submitPin,
    send,
    disconnect,
    reconnect,
  };
}
