import test from "node:test";
import assert from "node:assert/strict";
import {
  ARROWS,
  buildCompletionCandidates,
  DEFAULT_COMPLETION_LIMIT,
  KEYWORD_SNIPPETS,
  rankCompletionCandidates,
  type CompletionCandidate,
} from "../src/editor/completion-model";
import { DIAGRAM_TEMPLATES } from "../src/templates";

void test("builds prioritized candidates and filters by diagram type", () => {
  const flowchart = buildCompletionCandidates({
    diagramType: "flowchart",
    symbols: [
      { name: "Start", kind: "node", line: 2 },
      { name: "helper", kind: "member", line: 3, container: "Start" },
      { name: "class", kind: "node", line: 4 },
    ],
    atLineStart: false,
  });

  assert.ok(flowchart.some((c) => c.kind === "symbol" && c.label === "Start"));
  assert.ok(!flowchart.some((c) => c.label === "helper"));
  assert.ok(!flowchart.some((c) => c.kind === "symbol" && c.label === "class"));
  assert.ok(flowchart.some((c) => c.label === "subgraph"));
  assert.ok(!flowchart.some((c) => c.label === "participant"));
  assert.equal(flowchart.find((c) => c.label === "subgraph")?.snippet, KEYWORD_SNIPPETS.subgraph);
  assert.equal(flowchart.find((c) => c.label === "classDef")?.snippet, KEYWORD_SNIPPETS.classDef);
  assert.ok(flowchart.some((c) => c.kind === "arrow" && c.label === "-->"));
  assert.ok(!flowchart.some((c) => c.kind === "template"));

  const symbols = flowchart.filter((c) => c.kind === "symbol");
  const keywords = flowchart.filter((c) => c.kind === "keyword");
  const arrows = flowchart.filter((c) => c.kind === "arrow");
  const at = (item: CompletionCandidate) => flowchart.indexOf(item);
  assert.ok(at(symbols[0]) < at(keywords[0]));
  assert.ok(at(keywords[keywords.length - 1]) < at(arrows[0]));
});

void test("keyword actions are distinct from keyword snippets", () => {
  const sequence = buildCompletionCandidates({
    diagramType: "sequence",
    atLineStart: false,
  });
  const note = sequence.find((c) => c.label === "note");
  assert.equal(note?.action, "note");
  assert.equal(note?.snippet, undefined);
  assert.ok(sequence.some((c) => c.label === "alt" && c.snippet));
  assert.ok(!sequence.some((c) => c.label === "direction"));
});

void test("class diagram gets inheritance arrows", () => {
  const candidates = buildCompletionCandidates({
    diagramType: "class",
    atLineStart: false,
  });
  const labels = candidates.filter((c) => c.kind === "arrow").map((c) => c.label);
  for (const arrow of ["<|--", "--|>", "*--", "--*", "o--", "<..", "..|>"]) {
    assert.ok(labels.includes(arrow), `missing ${arrow}`);
  }
  assert.ok(!labels.includes("==>"));
});

void test("line-start templates sort last but remain visible in the default list", () => {
  const candidates = buildCompletionCandidates({
    diagramType: null,
    atLineStart: true,
  });
  const ranked = rankCompletionCandidates(candidates, "");
  const templatePositions = ranked
    .map((c, index) => (c.kind === "template" ? index : -1))
    .filter((index) => index >= 0);
  const nonTemplateLast = Math.max(
    ...ranked.map((c, index) => (c.kind === "template" ? -1 : index)),
  );
  assert.ok(templatePositions.length > 0);
  assert.ok(templatePositions[0] > nonTemplateLast);
  assert.ok(DEFAULT_COMPLETION_LIMIT >= 46 + ARROWS.length + DIAGRAM_TEMPLATES.length);
});

void test("ranking prefers prefix matches, then priority and source order", () => {
  const make = (
    label: string,
    kind: CompletionCandidate["kind"],
    priority: number,
    order: number,
    matchText?: string,
  ): CompletionCandidate => ({
    label,
    insert: label,
    kind,
    priority,
    order,
    matchText,
  });
  const ranked = rankCompletionCandidates(
    [
      make("note", "keyword", 30, 0),
      make("-->", "arrow", 40, 0),
      make("Start", "symbol", 10, 1),
      make("state", "keyword", 30, 1),
      make("style", "keyword", 30, 2),
    ],
    "st",
  );
  assert.deepEqual(
    ranked.map((c) => c.label),
    ["Start", "state", "style"],
  );

  const substring = rankCompletionCandidates(
    [
      make("style", "keyword", 30, 0),
      make("note", "keyword", 30, 1),
      make("demo", "symbol", 10, 2, "demo note"),
    ],
    "not",
  );
  assert.deepEqual(
    substring.map((c) => c.label),
    ["note", "demo"],
  );
  assert.equal(rankCompletionCandidates([make("a", "keyword", 30, 0)], "zzz").length, 0);
  assert.equal(rankCompletionCandidates([make("a", "keyword", 30, 0), make("ab", "keyword", 30, 1)], "", 1).length, 1);
});
