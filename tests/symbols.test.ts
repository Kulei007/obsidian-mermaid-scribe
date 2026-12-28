import test from "node:test";
import assert from "node:assert/strict";
import { extractSymbols, type MermaidSymbol } from "../src/analysis/symbols";

function names(symbols: MermaidSymbol[], kind?: MermaidSymbol["kind"]): string[] {
  return symbols.filter((s) => !kind || s.kind === kind).map((s) => s.name);
}

void test("flowchart symbols ignore comments before the header and inline members", () => {
  const symbols = extractSymbols(
    [
      "%% leading comment",
      "flowchart TD",
      "  subgraph cluster1[Group]",
      "    A[Start] --> B{Choice}",
      "    B -->|Yes| C(Finish)",
      "  end",
    ].join("\n"),
  );
  assert.ok(names(symbols, "subgraph").includes("cluster1"));
  for (const name of ["A", "B", "C"]) {
    assert.ok(names(symbols, "node").includes(name), `missing ${name}`);
  }
});

void test("sequence participants retain aliases and messages infer participants", () => {
  const symbols = extractSymbols(
    [
      "sequenceDiagram",
      "  participant A as Alice",
      "  actor B as Bob",
      "  A->>B: Hello",
      "  B-->>A: Hi",
    ].join("\n"),
  );
  assert.equal(symbols.find((s) => s.name === "A")?.label, "Alice");
  assert.equal(symbols.find((s) => s.name === "B")?.label, "Bob");
  assert.ok(names(symbols, "participant").includes("A"));
  assert.ok(names(symbols, "participant").includes("B"));
});

void test("class members are container-qualified and inheritance adds classes", () => {
  const symbols = extractSymbols(
    [
      "classDiagram",
      "  class Animal {",
      "    +String name",
      "    +makeSound()",
      "  }",
      "  Animal <|-- Dog",
      "  class Cat",
    ].join("\n"),
  );
  assert.equal(names(symbols, "class").filter((n) => n === "Animal").length, 1);
  assert.ok(names(symbols, "class").includes("Dog"));
  assert.ok(names(symbols, "class").includes("Cat"));
  const members = symbols.filter((s) => s.kind === "member");
  assert.ok(members.some((s) => s.container === "Animal" && s.name === "makeSound()"));
  assert.ok(members.some((s) => s.container === "Animal" && s.name === "String name"));
});

void test("ER relations and entity blocks are extracted", () => {
  const symbols = extractSymbols(
    [
      "erDiagram",
      "  CUSTOMER ||--o{ ORDER : places",
      "  ORDER {",
      "    int id",
      "  }",
    ].join("\n"),
  );
  assert.ok(names(symbols, "entity").includes("CUSTOMER"));
  assert.ok(names(symbols, "entity").includes("ORDER"));
  assert.equal(names(symbols, "entity").filter((n) => n === "ORDER").length, 1);
});

void test("state transitions and aliases are extracted", () => {
  const symbols = extractSymbols(
    [
      "stateDiagram-v2",
      "  [*] --> Idle",
      '  state "Running State" as Running',
      "  Running --> [*]",
    ].join("\n"),
  );
  assert.ok(names(symbols, "state").includes("Idle"));
  assert.ok(names(symbols, "state").includes("Running"));
  assert.equal(symbols.find((s) => s.name === "Running")?.label, "Running State");
  assert.ok(!names(symbols).includes("[*]"));
});

void test("gantt tasks and sections", () => {
  const symbols = extractSymbols(
    [
      "gantt",
      "  title Plan",
      "  dateFormat YYYY-MM-DD",
      "  section Phase 1",
      "  Task A :a1, 2026-01-01, 30d",
      "  Task B :after a1, 20d",
    ].join("\n"),
  );
  assert.ok(names(symbols, "section").includes("Phase 1"));
  assert.ok(names(symbols, "task").includes("a1"));
  assert.ok(names(symbols, "task").includes("Task B"));
});

void test("pie, timeline, journey and quadrant symbols", () => {
  assert.deepEqual(
    names(extractSymbols('pie title Distribution\n  "A" : 40\n  "B" : 60'), "slice"),
    ["A", "B"],
  );
  const timeline = extractSymbols(
    "timeline\n  title History\n  section 2024\n  2025 : Event A : Event B\n  : Event C",
  );
  assert.ok(names(timeline, "section").includes("2024"));
  assert.ok(names(timeline, "item").includes("Event A"));
  assert.ok(names(timeline, "item").includes("Event B"));
  assert.ok(names(timeline, "item").includes("Event C"));
  assert.ok(!names(timeline, "item").includes("2025"));
  const journey = extractSymbols("journey\n  title Trip\n  section Booking\n    Sign up: 5: User");
  assert.ok(names(journey, "section").includes("Booking"));
  assert.ok(names(journey, "task").includes("Sign up"));
  assert.deepEqual(
    names(extractSymbols('quadrantChart\n  "Idea A": [0.7, 0.8]'), "item"),
    ["Idea A"],
  );
});

void test("gitGraph, mindmap and xychart symbols", () => {
  const git = extractSymbols(
    [
      "gitGraph",
      '  commit id:"abc"',
      "  branch develop",
      "  checkout develop",
      '  tag: "v1"',
      "  commit",
    ].join("\n"),
  );
  assert.ok(names(git, "commit").includes("abc"));
  assert.ok(names(git, "branch").includes("develop"));
  assert.ok(names(git, "commit").includes("v1"));

  const mindmap = extractSymbols("mindmap\n  root((Root))\n    Branch A");
  assert.ok(names(mindmap, "node").includes("root"));
  assert.ok(names(mindmap, "node").includes("Branch"));

  const xy = extractSymbols(
    [
      "xychart-beta",
      "  x-axis [jan, feb, mar]",
      '  bar "Sales" [10, 20, 30]',
    ].join("\n"),
  );
  assert.deepEqual(names(xy, "category"), ["jan", "feb", "mar"]);
  assert.deepEqual(names(xy, "series"), ["Sales"]);
});

void test("block, architecture, radar, sankey and treemap symbols", () => {
  const block = extractSymbols(
    "block-beta\n  columns 3\n  a[\"A\"] b[\"B\"]\n  a --> b",
  );
  assert.deepEqual(names(block, "node"), ["a", "b"]);

  const architecture = extractSymbols(
    [
      "architecture-beta",
      "  group api(cloud)[API]",
      "  service db(database)[Database] in api",
      "  service server(server)[Server] in api",
      "  db:L -- R:server",
    ].join("\n"),
  );
  assert.ok(names(architecture, "group").includes("api"));
  assert.ok(names(architecture, "service").includes("db"));
  assert.ok(names(architecture, "service").includes("server"));

  const radar = extractSymbols(
    [
      "radar-beta",
      '  axis a["A"], b["B"], c["C"]',
      '  curve c1["Series 1"]',
      "  c1{3, 4, 5}",
    ].join("\n"),
  );
  assert.deepEqual(names(radar, "category"), ["a", "b", "c"]);
  assert.deepEqual(names(radar, "series"), ["c1"]);

  assert.deepEqual(
    names(extractSymbols("sankey-beta\n  A,B,10\n  B,C,20"), "node"),
    ["A", "B", "C"],
  );
  assert.deepEqual(
    names(extractSymbols('treemap-beta\n  "Root"\n  "Branch A": 10'), "item"),
    ["Root", "Branch A"],
  );
});
