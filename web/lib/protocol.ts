export type SpecialKeyName =
  | "esc"
  | "tab"
  | "enter"
  | "space"
  | "backspace"
  | "delete"
  | "insert"
  | "home"
  | "end"
  | "page_up"
  | "page_down"
  | "up"
  | "down"
  | "left"
  | "right"
  | "ctrl"
  | "alt"
  | "shift"
  | "win"
  | "print_screen"
  | "caps_lock"
  | "f1"
  | "f2"
  | "f3"
  | "f4"
  | "f5"
  | "f6"
  | "f7"
  | "f8"
  | "f9"
  | "f10"
  | "f11"
  | "f12";

export type ModifierKeyName = "ctrl" | "alt" | "shift" | "win";

export type KeyAction = "tap" | "down" | "up";

export type MouseButton = "left" | "right" | "middle";

export type MouseClickAction = "click" | "down" | "up";

export type ClientMessage =
  | { type: "auth"; pin?: string; token?: string }
  | { type: "text"; value: string }
  | { type: "key"; key: string; action?: KeyAction }
  | { type: "shortcut"; keys: string[] }
  | { type: "backspace"; count: number }
  | { type: "mouse_move"; dx: number; dy: number }
  | { type: "mouse_click"; button: MouseButton; action?: MouseClickAction }
  | { type: "scroll"; dx?: number; dy: number }
  | { type: "ping" };

export type AuthFailureReason = "invalid_pin" | "locked" | "invalid_token";

export type ServerMessage =
  | {
      type: "auth_result";
      ok: true;
      token: string;
      hostname: string;
    }
  | {
      type: "auth_result";
      ok: false;
      reason: AuthFailureReason;
      attempts_left?: number;
      retry_after?: number;
    }
  | { type: "pong" }
  | {
      type: "notice";
      code: "kicked" | "agent_disconnect";
      message: string;
    }
  | { type: "error"; message: string };
