import test from "node:test";
import assert from "node:assert/strict";
import {
  buildQueryCandidates,
  isGuardExemptQuery,
  resolveCompletionQuery,
} from "../src/editor/completion-query";
import {
  rankCompletionCandidates,
  STYLE_COLOR_VALUES,
  STYLE_PROPERTIES,
  type CompletionCandidate,
} from "../src/editor/completion-model";
import {
  COLOR_VALUE_OPTIONS,
  getFrontmatterCompletion,
  isColorConfigKey,
  valueOptionsFor,
} from "../src/analysis/frontmatter";
import { extractSymbols } from "../src/analysis/symbols";

void test("resolves classDef/style/linkStyle property and value queries", () => {
  const property = resolveCompletionQuery({
    before: "classDef important fill",
    diagramType: "flowchart",
  });
  assert.equal(property?.kind, "style-property");
  assert.equal(property?.query, "fill");
  assert.equal(property?.fromOffset, "classDef important ".length);
  assert.deepEqual(property?.usedProperties, []);

  const matching = rankCompletionCandidates(
    buildQueryCandidates(property, { diagramType: "flowchart" }),
    "fill",
  );
  assert.equal(matching[0].label, "fill:");
  assert.equal(matching[0].action, "style-property");

  const chained = resolveCompletionQuery({
    before: "classDef important fill:#fff, st",
    diagramType: "flowchart",
  });
  assert.equal(chained?.kind, "style-property");
  assert.equal(chained?.query, "st");
  assert.equal(chained?.fromOffset, "classDef important fill:#fff, ".length);
  assert.deepEqual(chained?.usedProperties, ["fill:"]);
  const chainedCandidates = rankCompletionCandidates(
    buildQueryCandidates(chained, { diagramType: "flowchart" }),
    "st",
  );
  assert.ok(chainedCandidates.some((candidate) => candidate.label === "stroke:"));
  assert.ok(chainedCandidates.every((candidate) => candidate.label !== "fill:"));

  const empty = resolveCompletionQuery({
    before: "  style A ",
    diagramType: "flowchart",
  });
  assert.equal(empty?.kind, "style-property");
  assert.equal(empty?.query, "");
  assert.equal(empty?.fromOffset, "  style A ".length);
  assert.equal(
    buildQueryCandidates(empty, { diagramType: "flowchart" }).length,
    STYLE_PROPERTIES.length,
  );

  const afterComma = resolveCompletionQuery({
    before: "linkStyle 0 fill:#fff, ",
    diagramType: "flowchart",
  });
  assert.equal(afterComma?.kind, "style-property");
  assert.deepEqual(afterComma?.usedProperties, ["fill:"]);
  assert.equal(
    buildQueryCandidates(afterComma, { diagramType: "flowchart" }).length,
    STYLE_PROPERTIES.length - 1,
  );

  assert.equal(
    resolveCompletionQuery({ before: "style ", diagramType: "flowchart" }),
    null,
  );
  assert.equal(
    resolveCompletionQuery({ before: "style A", diagramType: "flowchart" }),
    null,
  );
});

void test("offers style values and an optional color picker", () => {
  const value = resolveCompletionQuery({
    before: "linkStyle 0 stroke:#F",
    diagramType: "flowchart",
  });
  assert.equal(value?.kind, "style-value");
  assert.equal(value?.property?.name, "stroke:");
  assert.equal(value?.query, "#F");
  assert.equal(value?.fromOffset, "linkStyle 0 stroke:".length);
  assert.equal(isGuardExemptQuery(value), true);
  const ranked = rankCompletionCandidates(
    buildQueryCandidates(value, {
      diagramType: "flowchart",
      includeColorPicker: true,
    }),
    value.query,
  );
  assert.ok(ranked.some((candidate) => candidate.label === "#FFE6CC"));
  assert.equal(ranked[0].group, "style-value");

  const emptyValue = resolveCompletionQuery({
    before: "style A fill:",
    diagramType: "flowchart",
  });
  assert.equal(emptyValue?.kind, "style-value");
  assert.equal(emptyValue?.query, "");
  assert.equal(emptyValue?.fromOffset, "style A fill:".length);
  const withPicker = buildQueryCandidates(emptyValue, {
    diagramType: "flowchart",
    includeColorPicker: true,
  });
  assert.equal(withPicker.length, STYLE_COLOR_VALUES.length + 1);
  assert.ok(withPicker.some((candidate) => candidate.group === "color-picker"));
  const withoutPicker = buildQueryCandidates(emptyValue, {
    diagramType: "flowchart",
    includeColorPicker: false,
  });
  assert.equal(withoutPicker.length, STYLE_COLOR_VALUES.length);
  assert.ok(!withoutPicker.some((candidate) => candidate.group === "color-picker"));

  const opacity = resolveCompletionQuery({
    before: "style A opacity:0.",
    diagramType: "flowchart",
  });
  assert.equal(opacity?.kind, "style-value");
  const opacityCandidates = rankCompletionCandidates(
    buildQueryCandidates(opacity, { diagramType: "flowchart" }),
    opacity.query,
  );
  assert.equal(opacityCandidates[0].label, "0.1");
});

void test("completes keys and values inside %%{init}%% directives", () => {
  const rootKey = resolveCompletionQuery({
    before: "%%{init: {",
    diagramType: "flowchart",
  });
  assert.equal(rootKey?.kind, "init-key");
  assert.equal(rootKey?.query, "");
  assert.deepEqual(rootKey?.initPath, []);
  assert.equal(rootKey?.fromOffset, "%%{init: {".length);
  const themes = rankCompletionCandidates(
    buildQueryCandidates(rootKey, { diagramType: "flowchart" }),
    "the",
  );
  assert.equal(themes[0].label, "theme");
  assert.equal(themes[0].insert, "theme: ");

  const themeValue = resolveCompletionQuery({
    before: '%%{init: {"theme": "da',
    diagramType: "flowchart",
  });
  assert.equal(themeValue?.kind, "init-value");
  assert.equal(themeValue?.initKey, "theme");
  assert.equal(themeValue?.inQuote, true);
  assert.equal(themeValue?.query, "da");
  assert.equal(themeValue?.fromOffset, '%%{init: {"theme": "'.length);
  assert.equal(isGuardExemptQuery(themeValue), true);
  const dark = rankCompletionCandidates(
    buildQueryCandidates(themeValue, { diagramType: "flowchart" }),
    themeValue.query,
  );
  assert.equal(dark[0].label, "dark");
  assert.equal(dark[0].group, "init-value");

  const nestedKey = resolveCompletionQuery({
    before: '%%{init: {"themeVariables": {"primaryC',
    diagramType: "flowchart",
  });
  assert.equal(nestedKey?.kind, "init-key");
  assert.deepEqual(nestedKey?.initPath, ["themeVariables"]);
  assert.equal(nestedKey?.inQuote, true);
  assert.equal(nestedKey?.query, "primaryC");
  assert.equal(
    nestedKey?.fromOffset,
    '%%{init: {"themeVariables": {"'.length,
  );
  const primary = rankCompletionCandidates(
    buildQueryCandidates(nestedKey, { diagramType: "flowchart" }),
    nestedKey.query,
  );
  assert.equal(primary[0].label, "primaryColor");
  assert.equal(primary[0].insert, "primaryColor");

  const nestedColor = resolveCompletionQuery({
    before: '%%{init: {"themeVariables": {"primaryColor": "#F',
    diagramType: "flowchart",
  });
  assert.equal(nestedColor?.kind, "init-value");
  assert.deepEqual(nestedColor?.initPath, ["themeVariables"]);
  assert.equal(nestedColor?.initKey, "primaryColor");
  assert.equal(nestedColor?.inQuote, true);
  const colors = rankCompletionCandidates(
    buildQueryCandidates(nestedColor, { diagramType: "flowchart" }),
    nestedColor.query,
  );
  assert.ok(colors.length > 0);
  assert.ok(colors.every((candidate) => candidate.label.startsWith("#")));
  assert.ok(colors.some((candidate) => candidate.label === "#FFE6CC"));

  const unquoted = resolveCompletionQuery({
    before: '%%{init: {"theme": ',
    diagramType: "flowchart",
  });
  assert.equal(unquoted?.kind, "init-value");
  assert.equal(unquoted?.query, "");
  assert.equal(unquoted?.inQuote, false);
  assert.ok(
    buildQueryCandidates(unquoted, { diagramType: "flowchart" }).some(
      (candidate) => candidate.label === "dark",
    ),
  );

  assert.equal(
    resolveCompletionQuery({
      before: '%%{init: {"theme": "dark"}',
      diagramType: "flowchart",
    }),
    null,
  );
  assert.equal(
    resolveCompletionQuery({
      before: '%%{init: {"theme": "dark"}}%%',
      diagramType: "flowchart",
    }),
    null,
  );
});

void test("completes direction values and diagram-aware symbol targets", () => {
  const direction = resolveCompletionQuery({
    before: "  direction ",
    diagramType: "flowchart",
  });
  assert.equal(direction?.kind, "direction");
  assert.equal(direction?.query, "");
  assert.equal(direction?.fromOffset, "  direction ".length);
  assert.equal(isGuardExemptQuery(direction), false);
  const directionCandidates = buildQueryCandidates(direction, {
    diagramType: "flowchart",
  });
  assert.equal(directionCandidates.length, 5);
  assert.equal(
    rankCompletionCandidates(directionCandidates, "从右")[0].label,
    "RL",
  );

  const flowSymbols = extractSymbols(
    'flowchart TD\n  A["Alpha Node"] --> B[Start]\n  subgraph G[Group One]\n  end',
  );
  const flowTarget = resolveCompletionQuery({
    before: "A --> al",
    diagramType: "flowchart",
  });
  assert.equal(flowTarget?.kind, "target");
  assert.equal(flowTarget?.query, "al");
  assert.equal(flowTarget?.fromOffset, "A --> ".length);
  assert.deepEqual(flowTarget?.targetKinds, ["node", "subgraph"]);
  const flowCandidates = rankCompletionCandidates(
    buildQueryCandidates(flowTarget, {
      diagramType: "flowchart",
      symbols: flowSymbols,
    }),
    flowTarget.query,
  );
  assert.equal(flowCandidates[0].label, "A");
  assert.equal(flowCandidates[0].name, "Alpha Node");

  const emptyTarget = resolveCompletionQuery({
    before: "A --> ",
    diagramType: "flowchart",
  });
  assert.equal(emptyTarget?.kind, "target");
  assert.equal(emptyTarget?.query, "");
  assert.equal(emptyTarget?.fromOffset, "A --> ".length);
  assert.equal(
    buildQueryCandidates(emptyTarget, {
      diagramType: "flowchart",
      symbols: flowSymbols,
    }).length,
    3,
  );

  const labelledEdge = resolveCompletionQuery({
    before: "A -->|yes| Be",
    diagramType: "flowchart",
  });
  assert.equal(labelledEdge?.kind, "target");
  assert.equal(labelledEdge?.query, "Be");

  const note = resolveCompletionQuery({
    before: "note over A, St",
    diagramType: "flowchart",
  });
  assert.equal(note?.kind, "target");
  assert.equal(note?.query, "St");
  assert.equal(note?.fromOffset, "note over A, ".length);
  assert.equal(
    rankCompletionCandidates(
      buildQueryCandidates(note, {
        diagramType: "flowchart",
        symbols: flowSymbols,
      }),
      "St",
    )[0].label,
    "B",
  );
  assert.equal(
    resolveCompletionQuery({
      before: "note over ",
      diagramType: "flowchart",
    })?.query,
    "",
  );
  assert.equal(
    resolveCompletionQuery({
      before: "note over",
      diagramType: "flowchart",
    }),
    null,
  );

  const er = resolveCompletionQuery({
    before: "CUSTOMER ||--o{ ORDER",
    diagramType: "er",
  });
  assert.equal(er?.kind, "target");
  assert.equal(er?.query, "ORDER");
  assert.equal(er?.fromOffset, "CUSTOMER ||--o{ ".length);
  assert.deepEqual(er?.targetKinds, ["entity"]);

  const cls = resolveCompletionQuery({
    before: "Base <|-- Der",
    diagramType: "class",
  });
  assert.equal(cls?.kind, "target");
  assert.equal(cls?.query, "Der");
  assert.deepEqual(cls?.targetKinds, ["class"]);

  const sequenceSymbols = extractSymbols(
    "sequenceDiagram\n  participant A as Alice\n  participant B as Bob",
  );
  const activate = resolveCompletionQuery({
    before: "activate Al",
    diagramType: "sequence",
  });
  assert.equal(activate?.kind, "target");
  assert.equal(activate?.query, "Al");
  assert.deepEqual(activate?.targetKinds, ["participant"]);
  assert.equal(
    rankCompletionCandidates(
      buildQueryCandidates(activate, {
        diagramType: "sequence",
        symbols: sequenceSymbols,
      }),
      "Al",
    )[0].label,
    "A",
  );
  assert.equal(
    resolveCompletionQuery({
      before: "activate",
      diagramType: "sequence",
    }),
    null,
  );
  const activateEmpty = resolveCompletionQuery({
    before: "  activate ",
    diagramType: "sequence",
  });
  assert.equal(activateEmpty?.kind, "target");
  assert.equal(activateEmpty?.query, "");
  assert.equal(activateEmpty?.fromOffset, "  activate ".length);
  assert.equal(
    resolveCompletionQuery({
      before: "  deactivate ",
      diagramType: "sequence",
    })?.query,
    "",
  );

  const architectureSymbols = extractSymbols(
    "architecture-beta\n  group api(cloud)[API Group]\n  service db(database)[Database]\n  service web(server)[Web Server]\n",
  );
  const archTarget = resolveCompletionQuery({
    before: "db:L -- R:we",
    diagramType: "architecture",
  });
  assert.equal(archTarget?.kind, "target");
  assert.equal(archTarget?.query, "we");
  assert.equal(archTarget?.fromOffset, "db:L -- R:".length);
  const archCandidates = rankCompletionCandidates(
    buildQueryCandidates(archTarget, {
      diagramType: "architecture",
      symbols: architectureSymbols,
    }),
    archTarget.query,
  );
  assert.equal(archCandidates[0].label, "web");
  assert.equal(archCandidates[0].name, "Web Server");
});

void test("ranks word and alias prefixes ahead of substrings", () => {
  const candidates: CompletionCandidate[] = [
    {
      label: "XalphaY",
      insert: "XalphaY",
      kind: "symbol",
      priority: 10,
      order: 0,
    },
    {
      label: "B",
      insert: "B",
      kind: "symbol",
      priority: 10,
      order: 1,
      matchText: "B Beta Alpha",
    },
    {
      label: "A",
      insert: "A",
      kind: "symbol",
      priority: 10,
      order: 2,
      matchText: "A Alpha Node",
    },
    {
      label: "alpha",
      insert: "alpha",
      kind: "symbol",
      priority: 10,
      order: 3,
    },
  ];
  assert.deepEqual(
    rankCompletionCandidates(candidates, "alpha").map((c) => c.label),
    ["alpha", "B", "A", "XalphaY"],
  );

  const alias: CompletionCandidate = {
    label: "X",
    insert: "X",
    kind: "symbol",
    priority: 10,
    order: 0,
    matchText: "X 起始节点",
  };
  assert.equal(
    rankCompletionCandidates([alias], "起始")[0].label,
    "X",
  );
  assert.equal(rankCompletionCandidates([alias], "节点")[0].label, "X");
});

void test("frontmatter colors expose raw swatches and quoted YAML values", () => {
  assert.equal(isColorConfigKey("primaryColor"), true);
  assert.equal(isColorConfigKey("fontSize"), false);
  assert.deepEqual(valueOptionsFor("primaryColor"), COLOR_VALUE_OPTIONS);
  assert.ok(valueOptionsFor("primaryColor").includes("#DAE8FC"));

  const lines = [
    "---",
    "config:",
    "  theme: base",
    "  themeVariables:",
    '    primaryColor: "#D',
    "---",
  ];
  const completion = getFrontmatterCompletion(
    (index) => lines[index] ?? "",
    lines.length - 1,
    4,
    lines[4].length,
  );
  assert.deepEqual(completion, {
    kind: "values",
    parentKey: "themeVariables",
    key: "primaryColor",
    partial: '"#D',
  });
});

void test("extracts display-name aliases from supported diagrams", () => {
  const flow = extractSymbols(
    'flowchart TD\n  A["Alpha Node"] --> B[Start]\n  subgraph G[Group One]\n  end',
  );
  assert.equal(flow.find((s) => s.name === "A")?.label, "Alpha Node");
  assert.equal(flow.find((s) => s.name === "G")?.label, "Group One");

  const cls = extractSymbols(
    'classDiagram\n  class User["User Account"]\n  class Order {\n    +total\n  }',
  );
  assert.equal(cls.find((s) => s.name === "User")?.label, "User Account");

  const er = extractSymbols(
    'erDiagram\n  CUSTOMER["Customer Record"] {\n    string name\n  }',
  );
  assert.equal(
    er.find((s) => s.name === "CUSTOMER")?.label,
    "Customer Record",
  );

  const architecture = extractSymbols(
    "architecture-beta\n  group api(cloud)[API Group]\n  service db(database)[Database]\n",
  );
  assert.equal(
    architecture.find((s) => s.name === "api")?.label,
    "API Group",
  );
  assert.equal(
    architecture.find((s) => s.name === "db")?.label,
    "Database",
  );

  const sequence = extractSymbols("sequenceDiagram\n  participant A as Alice");
  assert.equal(sequence.find((s) => s.name === "A")?.label, "Alice");
});
