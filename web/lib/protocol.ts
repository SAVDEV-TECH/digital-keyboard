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
  | "volume_up"
  | "volume_down"
  | "volume_mute"
  | "media_play_pause"
  | "media_next"
  | "media_previous"
  | "equal"
  | "minus"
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

export const SPECIAL_KEY_SET: ReadonlySet<string> = new Set<SpecialKeyName>([
  "esc",
  "tab",
  "enter",
  "space",
  "backspace",
  "delete",
  "insert",
  "home",
  "end",
  "page_up",
  "page_down",
  "up",
  "down",
  "left",
  "right",
  "ctrl",
  "alt",
  "shift",
  "win",
  "print_screen",
  "caps_lock",
  "volume_up",
  "volume_down",
  "volume_mute",
  "media_play_pause",
  "media_next",
  "media_previous",
  "equal",
  "minus",
  "f1",
  "f2",
  "f3",
  "f4",
  "f5",
  "f6",
  "f7",
  "f8",
  "f9",
  "f10",
  "f11",
  "f12",
]);

export type ModifierKeyName = "ctrl" | "alt" | "shift" | "win";

export type KeyAction = "tap" | "down" | "up";

export type MouseButton = "left" | "right" | "middle";

export type MouseClickAction = "click" | "down" | "up";

export type AbsoluteMouseAction = "click" | "double_click" | "right_click" | "move";

export type SystemAction =
  | "lock"
  | "sleep"
  | "restart"
  | "shutdown"
  | "cancel_shutdown"
  | "brightness_get"
  | "brightness_up"
  | "brightness_down"
  | "brightness_set"
  | "privacy_shield"
  | "find_laptop"
  | "notify_laptop";

export type TimerAction = "sleep" | "lock" | "restart" | "shutdown";

export type PrivacyShieldMode = "hide_mute" | "lock_mute";

export interface LaptopStatus {
  battery_percent: number | null;
  charging: boolean | null;
  ram_percent: number | null;
  ram_used_gb: number | null;
  ram_total_gb: number | null;
  cpu_percent: number | null;
  active_window: string;
}

export interface AudioStatus {
  ok: boolean;
  volume: number | null;
  muted: boolean | null;
  message: string;
}

export interface TimerStatus {
  active: boolean;
  action: TimerAction | null;
  remaining_seconds: number;
  message: string;
  synced_at?: number;
}

export type CastControlAction =
  | "play"
  | "pause"
  | "toggle"
  | "seek"
  | "seek_by"
  | "volume"
  | "mute"
  | "fullscreen";

export interface CastStatus {
  active: boolean;
  session_id?: string;
  filename?: string;
  size?: number;
  mime_type?: string;
  playing?: boolean;
  current_time?: number;
  duration?: number;
  volume?: number;
  muted?: boolean;
  player_connected?: boolean;
}

export type ClientMessage =
  | {
      type: "auth";
      pin?: string;
      token?: string;
      remember?: boolean;
      device_name?: string;
    }
  | { type: "text"; value: string }
  | { type: "key"; key: string; action?: KeyAction }
  | { type: "shortcut"; keys: string[] }
  | { type: "backspace"; count: number }
  | { type: "mouse_move"; dx: number; dy: number }
  | { type: "mouse_click"; button: MouseButton; action?: MouseClickAction }
  | {
      type: "mouse_abs";
      x_norm: number;
      y_norm: number;
      action?: AbsoluteMouseAction;
      monitor?: string;
    }
  | { type: "scroll"; dx?: number; dy: number }
  | { type: "clipboard_set"; value: string }
  | { type: "clipboard_get" }
  | { type: "system"; action: SystemAction; value?: number; confirm?: boolean }
  | { type: "open_url"; url: string }
  | { type: "launch_app"; app: string }
  | { type: "status_get" }
  | { type: "privacy_shield"; mode?: PrivacyShieldMode }
  | { type: "audio_get" }
  | { type: "audio_set"; volume: number }
  | { type: "audio_mute"; muted: boolean }
  | { type: "timer_set"; action: TimerAction; minutes?: number; seconds?: number }
  | { type: "timer_cancel" }
  | { type: "timer_get" }
  | { type: "find_laptop" }
  | { type: "notify_laptop"; message: string; title?: string }
  | { type: "cast_status_get" }
  | { type: "cast_stop" }
  | {
      type: "cast_control";
      action: CastControlAction;
      value?: number;
      muted?: boolean;
    }
  | { type: "ping" };

export const WEB_APP_VERSION = "6.2.0";
export const WEB_APP_SHORT_VERSION = "v6.2";

export type AuthFailureReason = "invalid_pin" | "locked" | "invalid_token";

export type ServerMessage =
  | {
      type: "auth_result";
      ok: true;
      token: string;
      hostname: string;
      remembered?: boolean;
      device_name?: string;
      agent_version?: string;
    }
  | {
      type: "auth_result";
      ok: false;
      reason: AuthFailureReason;
      attempts_left?: number;
      retry_after?: number;
    }
  | { type: "pong" }
  | { type: "clipboard"; value: string }
  | { type: "clipboard_result"; ok: boolean; message?: string }
  | {
      type: "system_result";
      action: SystemAction;
      ok: boolean;
      message: string;
      brightness?: number | null;
    }
  | { type: "launch_result"; ok: boolean; message: string }
  | ({ type: "laptop_status" } & LaptopStatus)
  | ({ type: "audio_status" } & AudioStatus)
  | ({ type: "timer_status" } & TimerStatus)
  | ({ type: "cast_status" } & CastStatus)
  | {
      type: "cast_chunk_request";
      session_id: string;
      req_id: string;
      start: number;
      end: number;
    }
  | {
      type: "notice";
      code: "kicked" | "agent_disconnect";
      message: string;
    }
  | { type: "error"; message: string };
