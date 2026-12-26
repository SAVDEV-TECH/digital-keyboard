import assert from "node:assert/strict";
import test from "node:test";
import { computeTextDiff, diffToMessages } from "./textDiff.ts";

test("appending characters sends zero backspaces", () => {
  assert.deepEqual(computeTextDiff("hello", "hello world"), {
    backspaces: 0,
    insert: " world",
  });
});

test("autocorrect mid-word replacement computes exact backspaces and suffix", () => {
  assert.deepEqual(computeTextDiff("teh", "the"), {
    backspaces: 2,
    insert: "he",
  });

  assert.deepEqual(computeTextDiff("I recieved ", "I received "), {
    backspaces: 6,
    insert: "eived ",
  });
});

test("deleting characters sends backspaces with empty insert", () => {
  assert.deepEqual(computeTextDiff("hello", "hel"), {
    backspaces: 2,
    insert: "",
  });
});

test("emoji surrogate pairs count as 1 code point", () => {
  assert.deepEqual(computeTextDiff("hi 😀", "hi "), {
    backspaces: 1,
    insert: "",
  });

  assert.deepEqual(computeTextDiff("Price ₦50", "Price ₦500"), {
    backspaces: 0,
    insert: "0",
  });
});

test("newlines split into text chunks and enter key messages", () => {
  assert.deepEqual(diffToMessages("hello", "hello\nworld\n"), [
    { type: "key", key: "enter", action: "tap" },
    { type: "text", value: "world" },
    { type: "key", key: "enter", action: "tap" },
  ]);
});

test("identical strings produce no messages", () => {
  assert.deepEqual(diffToMessages("same", "same"), []);
});
