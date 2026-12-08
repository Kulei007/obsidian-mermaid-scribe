import {
  Completion,
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import { DIAGRAM_TEMPLATES } from "../templates";
import { t, templateLabel } from "../i18n";
import { PRESET_COLORS } from "../colors";
import type { MermaidSymbol, SymbolKind } from "../analysis/symbols";

export const KEYWORDS = [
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

const KIND_TO_COMPLETION: Record<SymbolKind, string> = {
  node: "variable",
  subgraph: "namespace",
  participant: "variable",
  class: "class",
  member: "property",
  entity: "type",
  state: "enum",
};

const KEYWORD_OPTIONS: Completion[] = KEYWORDS.map((label) => ({
  label,
  type: "keyword",
  detail: t("completion.keywordDetail"),
}));

const ARROW_OPTIONS: Completion[] = ARROWS.map((label) => ({
  label,
  type: "operator",
  detail: t("completion.arrowDetail"),
}));

const TEMPLATE_OPTIONS: Completion[] = DIAGRAM_TEMPLATES.map((template) => ({
  label: template.header,
  displayLabel: `${templateLabel(template)} (${template.header})`,
  type: "class",
  detail: t("completion.templateDetail"),
  apply: `${template.header}\n${template.body}`,
}));

function symbolOptions(symbols: MermaidSymbol[]): Completion[] {
  const keywordNames = new Set(KEYWORDS);
  const seen = new Set<string>();
  const options: Completion[] = [];

  for (const symbol of symbols) {
    if (symbol.kind === "member") continue;
    if (seen.has(symbol.name) || keywordNames.has(symbol.name)) continue;
    seen.add(symbol.name);
    options.push({
      label: symbol.name,
      type: KIND_TO_COMPLETION[symbol.kind],
      detail: t("completion.symbolDetail", {
        kind: symbol.kind,
        line: symbol.line,
      }),
    });
  }

  return options;
}

export function completeMermaid(
  context: CompletionContext,
  symbols: MermaidSymbol[] = [],
): CompletionResult | null {
  // `#` starts a hex color: offer the preset swatches instead of keywords.
  const colorMatch = context.matchBefore(/#[0-9a-fA-F]{0,6}$/);
  if (colorMatch) {
    const query = colorMatch.text.toLowerCase();
    const options: Completion[] = PRESET_COLORS.filter((hex) =>
      hex.startsWith(query),
    ).map((hex) => ({
      label: hex,
      apply: hex,
    }));
    return {
      from: colorMatch.from,
      options,
      validFor: /^#[0-9a-fA-F]*$/,
    };
  }

  const word = context.matchBefore(/[\w-]*/);
  if (!word) return null;
  if (word.from === word.to && !context.explicit) return null;

  const line = context.state.doc.lineAt(context.pos);
  const beforeCursor = line.text.slice(0, context.pos - line.from);
  const atLineStart = beforeCursor.trim() === "";

  const options = [
    ...(atLineStart ? TEMPLATE_OPTIONS : []),
    ...KEYWORD_OPTIONS,
    ...ARROW_OPTIONS,
    ...symbolOptions(symbols),
  ];

  return {
    from: word.from,
    options,
    validFor: /^[\w-]*$/,
  };
}

/** Static completion source (no document symbols). */
export function mermaidCompletionSource(
  context: CompletionContext,
): CompletionResult | null {
  return completeMermaid(context);
}

/** Completion source that resolves symbols lazily on each trigger. */
export function createMermaidCompletionSource(
  getSymbols: () => MermaidSymbol[],
) {
  return (context: CompletionContext): CompletionResult | null =>
    completeMermaid(context, getSymbols());
}
