import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_COPY_FORMAT,
  getLastCopyFormat,
  hydrateCopyFormat,
  normalizeCopyFormat,
  setLastCopyFormat,
  subscribeCopyFormat,
} from "../src/utils/copy-format";

void test("copy format defaults safely and normalizes unknown values", () => {
  hydrateCopyFormat(undefined);
  assert.equal(DEFAULT_COPY_FORMAT, "png");
  assert.equal(getLastCopyFormat(), "png");
  assert.equal(normalizeCopyFormat("svg"), "svg");
  assert.equal(normalizeCopyFormat("png"), "png");
  assert.equal(normalizeCopyFormat("jpg"), "png");
  assert.equal(normalizeCopyFormat(null), "png");
});

void test("copy format remembers the last format and notifies subscribers once per change", () => {
  hydrateCopyFormat("png");
  const seen: string[] = [];
  const unsubscribe = subscribeCopyFormat((format) => seen.push(format));

  setLastCopyFormat("png");
  setLastCopyFormat("svg");
  setLastCopyFormat("svg");
  assert.equal(getLastCopyFormat(), "svg");

  unsubscribe();
  setLastCopyFormat("png");
  assert.equal(getLastCopyFormat(), "png");
  assert.deepEqual(seen, ["svg"]);

  hydrateCopyFormat("png");
});
