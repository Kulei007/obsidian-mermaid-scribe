import test from "node:test";
import assert from "node:assert/strict";
import {
  findFrontmatterBlock,
  firstHeaderLineAfterFrontmatter,
  getFrontmatterCompletion,
  keyOptionsFor,
  valueOptionsFor,
} from "../src/analysis/frontmatter";

function lines(text: string): string[] {
  return text.split("\n");
}

void test("frontmatter block and header discovery", () => {
  const text = ["", "---", "config:", "  theme: dark", "---", "flowchart TD"].join("\n");
  const getLine = (i: number) => lines(text)[i] ?? "";
  assert.deepEqual(findFrontmatterBlock(getLine, 5), { start: 1, end: 4 });
  assert.equal(firstHeaderLineAfterFrontmatter(getLine, 5), 5);
  assert.deepEqual(findFrontmatterBlock((i) => lines("---\ntitle: x")[i] ?? "", 1), {
    start: 0,
    end: null,
  });
  assert.equal(firstHeaderLineAfterFrontmatter((i) => lines("---\ntitle: x")[i] ?? "", 1), -1);
});

void test("top-level and config keys are completed with context-aware parents", () => {
  const top = getFrontmatterCompletion((i) => lines("---\nti\n---")[i] ?? "", 2, 1, 2);
  assert.deepEqual(top, { kind: "keys", parentKey: null, key: "", partial: "" });
  assert.ok(keyOptionsFor(null).includes("config"));

  const config = getFrontmatterCompletion(
    (i) => lines("---\nconfig:\n  flow\n---")[i] ?? "",
    3,
    2,
    6,
  );
  assert.equal(config?.kind, "keys");
  assert.equal(config?.parentKey, "config");
  assert.ok(keyOptionsFor("config").includes("flowchart"));
  assert.ok(keyOptionsFor("config").includes("xychart-beta") === false);
  assert.ok(keyOptionsFor("config").includes("themeVariables"));
});

void test("diagram and theme sub-sections expose their child keys", () => {
  const flow = getFrontmatterCompletion(
    (i) => lines("---\nconfig:\n  flowchart:\n    cur\n---")[i] ?? "",
    4,
    3,
    7,
  );
  assert.equal(flow?.parentKey, "flowchart");
  assert.equal(flow?.kind, "keys");
  assert.ok(keyOptionsFor("flowchart").includes("curve"));
  assert.ok(keyOptionsFor("flowchart").includes("htmlLabels"));
  assert.ok(keyOptionsFor("sequence").includes("mirrorActors"));
  assert.ok(keyOptionsFor("gantt").includes("barHeight"));
  assert.ok(keyOptionsFor("xyChart").includes("xAxis"));
  assert.ok(keyOptionsFor("sankey").includes("nodeAlignment"));
  assert.ok(keyOptionsFor("radar").includes("curveTension"));
  assert.ok(keyOptionsFor("architecture").includes("iconSize"));
  assert.ok(keyOptionsFor("themeVariables").includes("primaryColor"));
  assert.deepEqual(keyOptionsFor("notASection"), []);
});

void test("value completion exposes enums and booleans", () => {
  const value = getFrontmatterCompletion(
    (i) => lines("---\nconfig:\n  flowchart:\n    curve: lin\n---")[i] ?? "",
    4,
    3,
    15,
  );
  assert.deepEqual(value, {
    kind: "values",
    parentKey: "flowchart",
    key: "curve",
    partial: "lin",
  });
  assert.ok(valueOptionsFor("curve").includes("linear"));
  assert.ok(valueOptionsFor("mirrorActors").includes("true"));
  assert.ok(valueOptionsFor("nodeAlignment").includes("justify"));
  assert.ok(valueOptionsFor("theme").includes("dark"));

  const quoted = getFrontmatterCompletion(
    (i) => lines('---\nconfig:\n  theme: "base"\n---')[i] ?? "",
    3,
    2,
    16,
  );
  assert.equal(quoted, null);
});
