import type { ClientMessage } from "./protocol";

export interface TextDiff {
  backspaces: number;
  insert: string;
}

/**
 * Pure diff function for mobile autocorrect, swipe typing, and emoji edits.
 *
 * Uses Unicode code points (Array.from) so surrogate-pair emoji count as 1
 * character rather than 2 UTF-16 code units.
 */
export function computeTextDiff(previous: string, next: string): TextDiff {
  if (previous === next) {
    return { backspaces: 0, insert: "" };
  }

  const prevChars = Array.from(previous);
  const nextChars = Array.from(next);

  const minLen = Math.min(prevChars.length, nextChars.length);
  let prefixLen = 0;
  while (prefixLen < minLen && prevChars[prefixLen] === nextChars[prefixLen]) {
    prefixLen += 1;
  }

  const backspaces = prevChars.length - prefixLen;
  const insert = nextChars.slice(prefixLen).join("");

  return { backspaces, insert };
}

/**
 * Convert a text diff into ordered protocol messages.
 * Splits newlines into explicit Enter key taps so mobile keyboards that insert
 * '\n' via onChange instead of keydown still press Enter reliably.
 */
export function diffToMessages(previous: string, next: string): ClientMessage[] {
  const { backspaces, insert } = computeTextDiff(previous, next);
  const messages: ClientMessage[] = [];

  if (backspaces > 0) {
    messages.push({ type: "backspace", count: backspaces });
  }

  if (insert.length > 0) {
    const normalized = insert.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const lines = normalized.split("\n");
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].length > 0) {
        messages.push({ type: "text", value: lines[i] });
      }
      if (i < lines.length - 1) {
        messages.push({ type: "key", key: "enter", action: "tap" });
      }
    }
  }

  return messages;
}
