import { findFrontmatterBlock, GetLine } from "./frontmatter";

export type DiagramType =
  | "flowchart"
  | "sequence"
  | "class"
  | "state"
  | "er"
  | "gantt"
  | "pie"
  | "mindmap"
  | "timeline"
  | "gitGraph"
  | "journey"
  | "quadrant"
  | "xychart"
  | "block"
  | "architecture"
  | "radar"
  | "sankey"
  | "treemap";

/** Diagram-type header keywords: only suggested before a type is chosen. */
const DIAGRAM_TYPE_KEYWORDS = new Set([
  "flowchart",
  "graph",
  "sequenceDiagram",
  "classDiagram",
  "stateDiagram-v2",
  "erDiagram",
  "gantt",
  "pie",
  "mindmap",
  "timeline",
  "gitGraph",
  "journey",
  "quadrantChart",
  "xychart-beta",
  "block-beta",
  "architecture-beta",
  "radar-beta",
  "sankey-beta",
  "treemap-beta",
]);

export function detectDiagramTypeFromHeader(
  header: string,
): DiagramType | null {
  const normalized = header.trim().toLowerCase();
  if (normalized.startsWith("flowchart") || normalized.startsWith("graph")) {
    return "flowchart";
  }
  if (normalized.startsWith("sequencediagram")) return "sequence";
  if (normalized.startsWith("classdiagram")) return "class";
  if (normalized.startsWith("statediagram")) return "state";
  if (normalized.startsWith("erdiagram")) return "er";
  if (normalized.startsWith("gantt")) return "gantt";
  if (normalized.startsWith("pie")) return "pie";
  if (normalized.startsWith("mindmap")) return "mindmap";
  if (normalized.startsWith("timeline")) return "timeline";
  if (normalized.startsWith("gitgraph")) return "gitGraph";
  if (normalized.startsWith("journey")) return "journey";
  if (normalized.startsWith("quadrantchart")) return "quadrant";
  if (normalized.startsWith("xychart")) return "xychart";
  if (normalized.startsWith("block")) return "block";
  if (normalized.startsWith("architecture")) return "architecture";
  if (normalized.startsWith("radar")) return "radar";
  if (normalized.startsWith("sankey")) return "sankey";
  if (normalized.startsWith("treemap")) return "treemap";
  return null;
}

/** First non-blank, non-comment line after the config block that names a diagram type. */
export function findDiagramHeader(
  getLine: GetLine,
  lastLine: number,
): { line: number; type: DiagramType } | null {
  const block = findFrontmatterBlock(getLine, lastLine);
  const start = block
    ? block.end === null
      ? lastLine + 1
      : block.end + 1
    : 0;
  for (let i = start; i <= lastLine; i++) {
    const text = getLine(i).trim();
    if (!text || text.startsWith("%%")) continue;
    const type = detectDiagramTypeFromHeader(text);
    return type ? { line: i, type } : null;
  }
  return null;
}

/**
 * Diagram type used to filter completion at `cursorLine` (0-based). Returns
 * null when no type is present yet or the cursor is on/above the type line,
 * so the full candidate list stays available while choosing a type.
 */
export function diagramTypeForCompletion(
  getLine: GetLine,
  lastLine: number,
  cursorLine: number,
): DiagramType | null {
  const header = findDiagramHeader(getLine, lastLine);
  if (!header || cursorLine <= header.line) return null;
  return header.type;
}

const KEYWORD_DIAGRAM_TYPES: Record<string, DiagramType[]> = {
  subgraph: ["flowchart", "er"],
  end: ["flowchart", "sequence", "er"],
  participant: ["sequence"],
  actor: ["sequence"],
  loop: ["sequence"],
  alt: ["sequence"],
  else: ["sequence"],
  opt: ["sequence"],
  par: ["sequence"],
  and: ["sequence"],
  rect: ["sequence"],
  note: ["sequence", "class", "state"],
  classDef: ["flowchart", "class", "state", "er"],
  class: ["flowchart", "class", "state", "er"],
  style: ["flowchart", "class", "state", "er"],
  linkStyle: ["flowchart"],
  click: ["flowchart", "class", "state"],
  direction: ["flowchart", "class", "state", "er"],
  title: [
    "sequence",
    "class",
    "state",
    "er",
    "gantt",
    "pie",
    "timeline",
    "gitGraph",
    "journey",
    "quadrant",
    "xychart",
    "block",
    "architecture",
    "radar",
    "treemap",
  ],
  section: ["gantt", "journey", "timeline"],
  dateFormat: ["gantt"],
  axisFormat: ["gantt"],
  autonumber: ["sequence"],
  activate: ["sequence"],
  deactivate: ["sequence"],
};

const ARROW_DIAGRAM_TYPES: Record<string, DiagramType[]> = {
  "-->": ["flowchart", "class", "state", "block", "architecture"],
  "---": ["flowchart", "block", "architecture"],
  "-.->": ["flowchart"],
  "==>": ["flowchart"],
  "-->>": ["sequence"],
  "->>": ["sequence"],
  "--x": ["flowchart", "sequence"],
  "--o": ["flowchart", "sequence", "class"],
  "->": ["sequence"],
  "--": ["class"],
  "..>": ["class"],
  "<--": ["flowchart", "class"],
  "<|--": ["class"],
  "--|>": ["class"],
  "*--": ["class"],
  "--*": ["class"],
  "o--": ["class"],
  "<..": ["class"],
  "..|>": ["class"],
  "||--o{": ["er"],
  "||--|{": ["er"],
};

export function isKeywordApplicable(
  keyword: string,
  type: DiagramType | null,
): boolean {
  if (DIAGRAM_TYPE_KEYWORDS.has(keyword)) return type === null;
  if (type === null) return true;
  // Accessibility directives are supported across Mermaid diagram types.
  if (keyword === "accTitle" || keyword === "accDescr") return true;
  const allowed = KEYWORD_DIAGRAM_TYPES[keyword];
  if (!allowed) return true;
  return allowed.includes(type);
}

export function isArrowApplicable(
  arrow: string,
  type: DiagramType | null,
): boolean {
  if (type === null) return true;
  const allowed = ARROW_DIAGRAM_TYPES[arrow];
  if (!allowed) return false;
  return allowed.includes(type);
}

export function isTemplateApplicable(
  header: string,
  type: DiagramType | null,
): boolean {
  if (type === null) return true;
  return detectDiagramTypeFromHeader(header) === type;
}
