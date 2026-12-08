import {
  Completion,
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import { DIAGRAM_TEMPLATES } from "../templates";
import {
  configKeyLabel,
  configValueLabel,
  symbolKindLabel,
  t,
  templateLabel,
} from "../i18n";
import {
  findFrontmatterBlock,
  FRONTMATTER_SNIPPET,
  FrontmatterCompletion,
  getFrontmatterCompletion,
  keyOptionsFor,
  valueOptionsFor,
} from "../analysis/frontmatter";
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

type NamedCompletion = Completion & { name?: string };

const TEMPLATE_OPTIONS: Completion[] = DIAGRAM_TEMPLATES.map(
  (template) =>
    ({
      label: template.header,
      name: templateLabel(template),
      type: "class",
      detail: t("completion.templateDetail"),
      apply: `${template.header}\n${template.body}`,
    }) as NamedCompletion,
);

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
      name: symbol.label,
      type: KIND_TO_COMPLETION[symbol.kind],
      detail: t("completion.symbolDetail", {
        kind: symbolKindLabel(symbol.kind),
        line: symbol.line,
      }),
    } as NamedCompletion);
  }

  return options;
}

/** Builds key/value completions for the frontmatter block. */
function buildFrontmatterResult(
  context: CompletionContext,
  frontmatter: FrontmatterCompletion,
): CompletionResult | null {
  const word = context.matchBefore(/[\w-]*/);
  const from = word ? word.from : context.pos;
  const options: Completion[] = [];

  if (frontmatter.kind === "values") {
    const partial = frontmatter.partial.toLowerCase();
    for (const value of valueOptionsFor(frontmatter.key)) {
      if (partial && !value.toLowerCase().startsWith(partial)) continue;
      options.push({
        label: value,
        name: configValueLabel(value),
        detail: t("completion.frontmatterValue"),
      } as NamedCompletion);
    }
  } else {
    for (const key of keyOptionsFor(frontmatter.parentKey)) {
      options.push({
        label: `${key}:`,
        name: configKeyLabel(key),
        detail: t("completion.frontmatterKey"),
      } as NamedCompletion);
    }
  }

  return options.length > 0
    ? { from, options, validFor: /^[\w-]*$/ }
    : null;
}

export function completeMermaid(
  context: CompletionContext,
  symbols: MermaidSymbol[] = [],
): CompletionResult | null {
  const doc = context.state.doc;
  const lineObj = doc.lineAt(context.pos);
  const lineIndex = lineObj.number - 1;
  const getLine = (index: number) => doc.line(index + 1).text;

  // Frontmatter config block: complete keys/values there, and suppress every
  // other completion (quoted values, hex colors, …).
  const block = findFrontmatterBlock(getLine, doc.lines - 1);
  const inFrontmatter =
    !!block &&
    lineIndex > block.start &&
    (block.end === null || lineIndex < block.end);
  if (inFrontmatter) {
    const frontmatter = getFrontmatterCompletion(
      getLine,
      doc.lines - 1,
      lineIndex,
      context.pos - lineObj.from,
    );
    return frontmatter ? buildFrontmatterResult(context, frontmatter) : null;
  }

  // Typing `---` on the first content line offers the full config block.
  const dash = context.matchBefore(/^-{1,3}$/);
  if (dash) {
    let firstContent = 1;
    while (
      firstContent <= doc.lines &&
      doc.line(firstContent).text.trim() === ""
    ) {
      firstContent++;
    }
    if (lineObj.number === firstContent) {
      return {
        from: dash.from,
        options: [
          {
            label: "---",
            detail: t("completion.frontmatterSnippet"),
            apply: FRONTMATTER_SNIPPET,
          },
        ],
        validFor: /^-*$/,
      };
    }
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
export function createMermaidCompletionSource(getSymbols: () => MermaidSymbol[]) {
  return (context: CompletionContext): CompletionResult | null =>
    completeMermaid(context, getSymbols());
}
