import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildSvgClipboardHtml,
  svgDataUri,
} from "../src/utils/copy-clipboard-payload";

const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
  '<text>图表</text></svg>';

function decodeDataUri(uri: string): string {
  const prefix = "data:image/svg+xml;base64,";
  assert.ok(uri.startsWith(prefix));
  const binary = atob(uri.slice(prefix.length));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

void test("SVG data URI round-trips UTF-8 markup as base64", () => {
  assert.equal(decodeDataUri(svgDataUri(SVG)), SVG);
});

void test("clipboard HTML embeds the SVG as an image instead of raw markup", () => {
  const html = buildSvgClipboardHtml(SVG);
  assert.ok(html.startsWith('<img src="data:image/svg+xml;base64,'));
  assert.ok(html.endsWith('" alt="Mermaid diagram">'));
  assert.equal(html.includes("<svg"), false);
  const src = /^<img src="([^"]+)"/.exec(html)?.[1];
  assert.ok(src);
  assert.equal(decodeDataUri(src), SVG);
});
