import { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { DIAGRAM_TEMPLATES } from "../templates";

const KEYWORDS = [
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
  "subgraph",
  "end",
  "participant",
  "actor",
  "loop",
  "alt",
  "else",
  "opt",
  "par",
  "and",
  "rect",
  "note",
  "classDef",
  "class",
  "style",
  "linkStyle",
  "click",
  "direction",
  "title",
  "section",
  "dateFormat",
  "axisFormat",
  "accTitle",
  "accDescr",
  "autonumber",
  "activate",
  "deactivate",
];

const ARROWS = [
  "-->",
  "---",
  "-.->",
  "==>",
  "-->>",
  "->>",
  "--x",
  "--o",
  "<--",
  "->",
  "--",
  "..>",
  "||--o{",
  "||--|{",
];

const KEYWORD_OPTIONS: Completion[] = KEYWORDS.map((label) => ({
  label,
  type: "keyword",
  detail: "Mermaid keyword",
}));

const ARROW_OPTIONS: Completion[] = ARROWS.map((label) => ({
  label,
  type: "operator",
  detail: "Mermaid arrow",
}));

const TEMPLATE_OPTIONS: Completion[] = DIAGRAM_TEMPLATES.map((template) => ({
  label: template.header,
  displayLabel: `${template.label} (${template.header})`,
  type: "class",
  detail: "Insert diagram template",
  apply: `${template.header}\n${template.body}`,
}));

export function mermaidCompletionSource(
  context: CompletionContext,
): CompletionResult | null {
  const word = context.matchBefore(/[\w-]*/);
  if (!word) return null;
  if (word.from === word.to && !context.explicit) return null;

  const line = context.state.doc.lineAt(context.pos);
  const beforeCursor = line.text.slice(0, context.pos - line.from);
  const atLineStart = beforeCursor.trim() === "";

  const options = atLineStart
    ? [...TEMPLATE_OPTIONS, ...KEYWORD_OPTIONS, ...ARROW_OPTIONS]
    : [...KEYWORD_OPTIONS, ...ARROW_OPTIONS];

  return {
    from: word.from,
    options,
    validFor: /^[\w-]*$/,
  };
}
