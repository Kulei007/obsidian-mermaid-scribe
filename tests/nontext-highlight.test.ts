import { test } from "node:test";
import assert from "node:assert/strict";
import { specialTextMatches } from "../src/editor/nontext-highlight";

void test("non-text highlighting finds escapes and HTML line-break tags", () => {
  const text = String.raw`hello\nworld<br/>end<b>bold</b>\t`;
  const matched = specialTextMatches(text).map((match) =>
    text.slice(match.index, match.index + match.length),
  );
  assert.deepEqual(matched, [
    String.raw`\n`,
    "<br/>",
    "<b>",
    "</b>",
    String.raw`\t`,
  ]);
});

void test("non-text highlighting ignores ordinary label text", () => {
  assert.deepEqual(specialTextMatches("plain text and numbers 123"), []);
});
