import test from "node:test";
import assert from "node:assert/strict";
import {
  detectDiagramTypeFromHeader,
  type DiagramType,
} from "../src/analysis/diagram-type";
import {
  buildMermaidBlock,
  DIAGRAM_TEMPLATES,
  findTemplateByHeader,
} from "../src/templates";

const ALL_TYPES: DiagramType[] = [
  "flowchart",
  "sequence",
  "class",
  "state",
  "er",
  "gantt",
  "pie",
  "mindmap",
  "timeline",
  "gitGraph",
  "journey",
  "quadrant",
  "xychart",
  "block",
  "architecture",
  "radar",
  "sankey",
  "treemap",
];

void test("templates cover every diagram type with valid headers", () => {
  assert.equal(new Set(DIAGRAM_TEMPLATES.map((t) => t.id)).size, DIAGRAM_TEMPLATES.length);
  const covered = new Set(
    DIAGRAM_TEMPLATES.map((t) => detectDiagramTypeFromHeader(t.header)),
  );
  for (const type of ALL_TYPES) {
    assert.ok(covered.has(type), `no template for ${type}`);
  }
  for (const template of DIAGRAM_TEMPLATES) {
    assert.notEqual(detectDiagramTypeFromHeader(template.header), null);
    const block = buildMermaidBlock(template);
    assert.ok(block.startsWith("```mermaid\n"));
    assert.ok(block.endsWith("\n```"));
    assert.ok(block.includes(template.header));
  }
});

void test("new templates exist and are found by header", () => {
  for (const id of ["xychart", "block", "architecture", "radar", "sankey", "treemap"]) {
    assert.ok(DIAGRAM_TEMPLATES.some((t) => t.id === id), `missing ${id}`);
  }
  assert.equal(findTemplateByHeader("xychart-beta")?.id, "xychart");
  assert.equal(findTemplateByHeader("block-beta")?.id, "block");
  assert.equal(findTemplateByHeader("architecture-beta")?.id, "architecture");
  assert.equal(findTemplateByHeader("radar-beta")?.id, "radar");
  assert.equal(findTemplateByHeader("sankey-beta")?.id, "sankey");
  assert.equal(findTemplateByHeader("treemap-beta")?.id, "treemap");
  assert.equal(findTemplateByHeader("graph LR")?.id, "flowchart");
  assert.equal(findTemplateByHeader("stateDiagram")?.id, "state");
});
