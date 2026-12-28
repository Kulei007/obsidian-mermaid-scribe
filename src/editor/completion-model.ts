import {
  isArrowApplicable,
  isKeywordApplicable,
  isTemplateApplicable,
  type DiagramType,
} from "../analysis/diagram-type";
import type { MermaidSymbol, SymbolKind } from "../analysis/symbols";
import { DIAGRAM_TEMPLATES, type DiagramTemplate } from "../templates";

/**
 * Shared completion vocabulary and candidate model for the three entry points:
 * CM6 native autocomplete (`.mmd`), Obsidian EditorSuggest (notes), and the
 * plugin's floating menu (notes).
 */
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

export const ARROWS = [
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
  "<|--",
  "--|>",
  "*--",
  "--*",
  "o--",
  "<..",
  "..|>",
];

/** VSCode-style keyword snippets with `${n:text}` tab stops. */
export const KEYWORD_SNIPPETS: Record<string, string> = {
  participant: "participant ${1:A} as ${2:Alice}",
  actor: "actor ${1:A} as ${2:Alice}",
  alt: "alt ${1:condition}\n\nelse\n\nend",
  opt: "opt ${1:condition}\n\nend",
  loop: "loop ${1:condition}\n\nend",
  par: "par ${1:condition}\n\nand\n\nend",
  subgraph: "subgraph ${1:title}\n\nend",
  title: "title ${1:Title}",
  activate: "activate ${1:A}",
  deactivate: "deactivate ${1:A}",
  section: "section ${1:Section}",
  direction: "direction ${1:TB}",
  classDef: "classDef ${1:myClass} fill:${2:#DAE8FC},stroke:${3:#82B366}",
};

export type CompletionCandidateKind =
  | "symbol"
  | "keyword"
  | "arrow"
  | "template"
  | "property"
  | "value"
  | "direction";
export type CompletionAction =
  | "note"
  | "rect"
  | "style"
  | "style-property"
  | "color-picker";
export type CompletionGroup =
  | "style-property"
  | "style-value"
  | "color-picker"
  | "init-key"
  | "init-value"
  | "direction";

export interface StyleProperty {
  /** Property including the trailing colon, e.g. `fill:`. */
  name: string;
  color?: boolean;
  values?: string[];
  aliases?: string[];
}

/** Style properties shared by `classDef`, `style` and `linkStyle`. */
export const STYLE_PROPERTIES: StyleProperty[] = [
  { name: "fill:", color: true, aliases: ["背景", "background"] },
  { name: "stroke:", color: true, aliases: ["边框", "border"] },
  { name: "color:", color: true, aliases: ["文字颜色", "text"] },
  { name: "stroke-width:", values: ["1px", "2px", "3px", "4px"], aliases: ["线宽"] },
  { name: "stroke-dasharray:", values: ["5 5", "3 3", "none"], aliases: ["虚线"] },
  { name: "opacity:", values: ["0.1", "0.25", "0.5", "0.75", "1"], aliases: ["透明度"] },
  { name: "font-size:", values: ["12px", "14px", "16px", "18px", "20px"] },
  { name: "font-weight:", values: ["normal", "bold"] },
  { name: "font-family:", values: ["Arial", "Georgia", "monospace"] },
  { name: "font-style:", values: ["normal", "italic"] },
  { name: "text-decoration:", values: ["none", "underline", "line-through"] },
  { name: "text-align:", values: ["left", "center", "right"] },
  { name: "background-color:", color: true },
  { name: "border-color:", color: true },
  { name: "border-width:", values: ["1px", "2px", "3px"] },
  { name: "border-style:", values: ["solid", "dashed", "dotted"] },
  { name: "padding:", values: ["0px", "4px", "8px", "12px"] },
  { name: "rx:", values: ["0px", "4px", "8px", "12px"] },
  { name: "ry:", values: ["0px", "4px", "8px", "12px"] },
  { name: "min-width:", values: ["50px", "100px", "150px", "200px"] },
  { name: "max-width:", values: ["200px", "300px", "400px"] },
];

export interface StyleColorValue {
  value: string;
  aliases?: string;
}

export const STYLE_COLOR_VALUES: StyleColorValue[] = [
  { value: "#DAE8FC", aliases: "light blue 浅蓝" },
  { value: "#D5E8D4", aliases: "light green 浅绿" },
  { value: "#FFE6CC", aliases: "light orange 浅橙" },
  { value: "#F8CECC", aliases: "light red 浅红" },
  { value: "#E1D5E7", aliases: "light purple 浅紫" },
  { value: "#FFF2CC", aliases: "light yellow 浅黄" },
  { value: "#FFFFFF", aliases: "white 白色" },
  { value: "#333333", aliases: "dark gray 深灰" },
  { value: "#ff0000", aliases: "red 红色" },
  { value: "#00aa00", aliases: "green 绿色" },
  { value: "#0000ff", aliases: "blue 蓝色" },
  { value: "transparent", aliases: "透明" },
  { value: "rgba(255, 255, 255, 0.5)", aliases: "半透明白" },
];

export function findStyleProperty(name: string): StyleProperty | undefined {
  const normalized = name.endsWith(":") ? name : `${name}:`;
  return STYLE_PROPERTIES.find((property) => property.name === normalized);
}

export interface CompletionCandidate {
  label: string;
  /** Text inserted when this candidate is accepted (defaults to label). */
  insert: string;
  /** Secondary label, e.g. a participant alias or localized template name. */
  name?: string;
  detail?: string;
  kind: CompletionCandidateKind;
  /** Unified ordering: symbols 10-19, keywords 30, arrows 40, templates 90. */
  priority: number;
  /** Position within the candidate's source list (tie breaker). */
  order: number;
  /** Extra text searched besides the label. */
  matchText?: string;
  /** Snippet template; mutually exclusive with an `action`. */
  snippet?: string;
  /** Chained UI flow handled by each adapter. */
  action?: CompletionAction;
  /** Fine-grained context group used for labels and chained actions. */
  group?: CompletionGroup;
  symbol?: MermaidSymbol;
  template?: DiagramTemplate;
  styleProperty?: StyleProperty;
  configKey?: string;
  configValue?: string;
}

export const SYMBOL_PRIORITY: Record<SymbolKind, number> = {
  node: 10,
  participant: 10,
  class: 10,
  entity: 10,
  state: 10,
  subgraph: 12,
  member: 20,
  section: 10,
  task: 10,
  slice: 10,
  commit: 10,
  branch: 10,
  category: 10,
  series: 10,
  service: 10,
  group: 10,
  item: 10,
};

export const KEYWORD_PRIORITY = 30;
export const ARROW_PRIORITY = 40;
export const TEMPLATE_PRIORITY = 90;
export const CONTEXT_PRIORITY = 5;
/** Large enough that low-priority line-start templates survive an empty query. */
export const DEFAULT_COMPLETION_LIMIT = 100;

export interface BuildCompletionCandidatesInput {
  diagramType: DiagramType | null;
  symbols?: MermaidSymbol[];
  atLineStart: boolean;
}

const ACTIONS = new Set(["note", "rect", "style"]);

function isCompletionAction(value: string): value is CompletionAction {
  return ACTIONS.has(value);
}

/**
 * Builds the complete, prioritized candidate list for a diagram context.
 * The function is deliberately independent of rendering and i18n.
 */
export function buildCompletionCandidates(
  input: BuildCompletionCandidatesInput,
): CompletionCandidate[] {
  const { diagramType, symbols = [], atLineStart } = input;
  const candidates: CompletionCandidate[] = [];
  const keywordNames = new Set(KEYWORDS);
  const seen = new Set<string>();

  symbols.forEach((symbol, index) => {
    if (symbol.kind === "member") return;
    if (seen.has(symbol.name) || keywordNames.has(symbol.name)) return;
    seen.add(symbol.name);
    candidates.push({
      label: symbol.name,
      insert: symbol.name,
      name: symbol.label,
      kind: "symbol",
      priority: SYMBOL_PRIORITY[symbol.kind] ?? 20,
      order: index,
      matchText: symbol.label
        ? `${symbol.name} ${symbol.label}`
        : symbol.name,
      symbol,
    });
  });

  KEYWORDS.forEach((keyword, index) => {
    if (!isKeywordApplicable(keyword, diagramType)) return;
    const action = isCompletionAction(keyword) ? keyword : undefined;
    candidates.push({
      label: keyword,
      insert: keyword,
      detail: undefined,
      kind: "keyword",
      priority: KEYWORD_PRIORITY,
      order: index,
      matchText: keyword,
      snippet: action ? undefined : KEYWORD_SNIPPETS[keyword],
      action,
    });
  });

  ARROWS.forEach((arrow, index) => {
    if (!isArrowApplicable(arrow, diagramType)) return;
    candidates.push({
      label: arrow,
      insert: arrow,
      kind: "arrow",
      priority: ARROW_PRIORITY,
      order: index,
      matchText: arrow,
    });
  });

  if (atLineStart) {
    DIAGRAM_TEMPLATES.forEach((template, index) => {
      if (!isTemplateApplicable(template.header, diagramType)) return;
      candidates.push({
        label: template.header,
        insert: `${template.header}\n${template.body}`,
        kind: "template",
        priority: TEMPLATE_PRIORITY,
        order: index,
        matchText: `${template.header} ${template.label} ${template.zhLabel}`,
        template,
      });
    });
  }

  return candidates;
}

function scoreMatch(label: string, matchText: string, query: string): number | null {
  if (label.startsWith(query) || matchText.startsWith(query)) return 0;
  const words = matchText.split(/[\s,|/()[\]{}]+/u).filter(Boolean);
  if (
    words.some((word) => word.startsWith(query) && word !== label)
  ) {
    return 1;
  }
  if (label.includes(query) || matchText.includes(query)) return 2;
  return null;
}

/**
 * Shared filtering and ordering: label/whole-text prefix, then word or alias
 * prefix, then substring, then priority and source order. A query only
 * filters; an empty query keeps all candidates.
 */
export function rankCompletionCandidates(
  candidates: CompletionCandidate[],
  query: string,
  limit: number = DEFAULT_COMPLETION_LIMIT,
): CompletionCandidate[] {
  const lower = query.trim().toLowerCase();
  const scored: Array<{ candidate: CompletionCandidate; score: number }> = [];

  for (const candidate of candidates) {
    if (!lower) {
      scored.push({ candidate, score: 0 });
      continue;
    }
    const label = candidate.label.toLowerCase();
    const matchText = (candidate.matchText ?? candidate.label).toLowerCase();
    const score = scoreMatch(label, matchText, lower);
    if (score !== null) scored.push({ candidate, score });
  }

  return scored
    .sort(
      (a, b) =>
        a.score - b.score ||
        a.candidate.priority - b.candidate.priority ||
        a.candidate.order - b.candidate.order,
    )
    .slice(0, Math.max(0, limit))
    .map(({ candidate }) => candidate);
}
