import {
  Completion,
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { DIAGRAM_TEMPLATES } from "../templates";
import {
  arrowDetail,
  keywordDetail,
  symbolKindLabel,
  t,
  templateLabel,
} from "../i18n";
import {
  findFrontmatterBlock,
  FRONTMATTER_SNIPPET,
} from "../analysis/frontmatter";
import {
  extractSymbols,
  MermaidSymbol,
  SymbolKind,
} from "../analysis/symbols";
import {
  DiagramType,
  diagramTypeForCompletion,
  isArrowApplicable,
  isKeywordApplicable,
  isTemplateApplicable,
} from "../analysis/diagram-type";
import { getCachedMermaidFences, stripQuotePrefix } from "./mermaid-fence";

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

import type { App } from "obsidian";
import { openColorMenu } from "./color-menu";
import {
  FrontmatterMenuItem,
  isFilterSessionActive,
  openFrontmatterMenu,
} from "./frontmatter-menu";
import { KEYWORD_SNIPPETS, snippetCompletionWithIndent } from "./snippets";

/**
 * `rect` and `note` get dedicated chained flows instead of a plain snippet:
 * rect opens the color components menu, note asks for its placement first.
 */
const SPECIAL_KEYWORDS = new Set(["rect", "note", "style", "classDef"]);

const KEYWORD_OPTIONS: Completion[] = KEYWORDS.flatMap((label) => {
  if (SPECIAL_KEYWORDS.has(label)) return [];
  const base: Completion = {
    label,
    type: "keyword",
    detail: keywordDetail(label),
  };
  const template = KEYWORD_SNIPPETS[label];
  return [template ? snippetCompletionWithIndent(template, base) : base];
});

/**
 * Diagram type around a CM6 editor position: fence-aware in Markdown notes
 * and whole-document in `.mmd` views. Returns null while no type header is
 * in effect above the cursor.
 */
export function diagramTypeAroundPos(
  view: EditorView,
  pos: number,
): DiagramType | null {
  const doc = view.state.doc;
  const lineIndex = doc.lineAt(pos).number - 1;
  const fence = getCachedMermaidFences(doc).find(
    (item) => pos >= item.contentFrom && pos <= item.contentTo,
  );
  if (!fence) {
    return diagramTypeForCompletion(
      (index) => doc.line(index + 1).text,
      doc.lines - 1,
      lineIndex,
    );
  }
  const lines: string[] = [];
  for (let i = fence.contentStartLine; i <= fence.contentEndLine; i++) {
    lines.push(stripQuotePrefix(doc.line(i + 1).text, fence.quoteDepth).rest);
  }
  return diagramTypeForCompletion(
    (index) => lines[index] ?? "",
    lines.length - 1,
    lineIndex - fence.contentStartLine,
  );
}

export function notePositionItems(
  diagramType: DiagramType | null = null,
): FrontmatterMenuItem[] {
  const detail = t("completion.notePosition");
  const multiName = t("completion.noteMultiLine");
  const single = (label: string, snippet: string): FrontmatterMenuItem => ({
    label,
    insert: label,
    detail,
    snippet,
  });
  const multi = (label: string, snippet: string): FrontmatterMenuItem => ({
    label,
    insert: label,
    name: multiName,
    detail,
    snippet,
  });
  // State diagrams only support `left of` / `right of`, and both accept a
  // multi-line body closed by `end note`.
  if (diagramType === "state") {
    return [
      single("right of", "right of ${1:A}: ${2:text}"),
      multi("right of", "right of ${1:A}\n  ${2:text}\nend note"),
      single("left of", "left of ${1:A}: ${2:text}"),
      multi("left of", "left of ${1:A}\n  ${2:text}\nend note"),
    ];
  }
  return [
    single("over", "over ${1:A,B}: ${2:text}"),
    single("right of", "right of ${1:A}: ${2:text}"),
    single("left of", "left of ${1:A}: ${2:text}"),
  ];
}

/** Inserts `note ` at the cursor and offers the placement candidates. */
export function insertNoteMenu(view: EditorView, pos: number): void {
  const text = "note ";
  view.dispatch({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
  });
  view.focus();
  const menuPos = pos + text.length;
  openFrontmatterMenu(
    view,
    menuPos,
    notePositionItems(diagramTypeAroundPos(view, menuPos)),
    {
      tabApplies: true,
      filterable: true,
    },
  );
}

/** Inserts `rect rgba(` at the cursor and opens the color components menu. */
export function insertRectColor(view: EditorView, pos: number, app?: App): void {
  const text = "rect rgba(";
  view.dispatch({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
  });
  view.focus();
  if (app) {
    openColorMenu({
      app,
      view,
      pos: pos + text.length,
      format: "rgba",
      mode: "components",
    });
  }
}

function noteOption(): Completion {
  return {
    label: "note",
    type: "keyword",
    detail: keywordDetail("note"),
    apply: (view, _completion, from, to) => {
      view.dispatch({
        changes: { from, to, insert: "note " },
        selection: { anchor: from + 5 },
      });
      view.focus();
      const menuPos = from + 5;
      openFrontmatterMenu(
        view,
        menuPos,
        notePositionItems(diagramTypeAroundPos(view, menuPos)),
        {
          tabApplies: true,
          filterable: true,
        },
      );
    },
  };
}

function rectOption(app?: App): Completion {
  return {
    label: "rect",
    type: "keyword",
    detail: keywordDetail("rect"),
    apply: (view, _completion, from, to) => {
      const text = "rect rgba(";
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
      });
      view.focus();
      if (app) {
        openColorMenu({
          app,
          view,
          pos: from + text.length,
          format: "rgba",
          mode: "components",
        });
      }
    },
  };
}

/** `fill:` / `stroke:` / `color:` open the swatch menu right after the colon. */
function styleAttributeItems(app?: App): FrontmatterMenuItem[] {
  const detail = t("completion.styleAttribute");
  const colorAttr = (label: string): FrontmatterMenuItem => ({
    label,
    insert: label,
    detail,
    run: (view, pos) => {
      view.dispatch({
        changes: { from: pos, insert: label },
        selection: { anchor: pos + label.length },
      });
      view.focus();
      if (app) {
        openColorMenu({
          app,
          view,
          pos: pos + label.length,
          format: "hex",
          mode: "full",
        });
      }
    },
  });
  return [
    colorAttr("fill:"),
    colorAttr("stroke:"),
    colorAttr("color:"),
    { label: "stroke-width:", insert: "stroke-width:", detail },
    { label: "opacity:", insert: "opacity:", detail },
  ];
}

/**
 * Symbols of the diagram around `pos`: in notes the document is the whole
 * note, so parse only the enclosing fence's content (the `.mmd` view has no
 * fences and parses its whole document).
 */
function symbolsAround(view: EditorView, pos: number): MermaidSymbol[] {
  const doc = view.state.doc;
  const fence = getCachedMermaidFences(doc).find(
    (item) => pos >= item.contentFrom && pos <= item.contentTo,
  );
  if (!fence) return extractSymbols(doc.toString());
  const lines: string[] = [];
  for (let i = fence.contentStartLine; i <= fence.contentEndLine; i++) {
    lines.push(stripQuotePrefix(doc.line(i + 1).text, fence.quoteDepth).rest);
  }
  return extractSymbols(lines.join("\n"));
}

/**
 * After `style ` the next token is a diagram node: offer the parsed symbols,
 * then chain into the attribute menu (which chains into the color menu).
 */
export function openStyleSymbolMenu(
  view: EditorView,
  pos: number,
  app?: App,
): void {
  const symbols = symbolsAround(view, pos).filter(
    (symbol) => symbol.kind !== "member",
  );
  const items: FrontmatterMenuItem[] = symbols.map((symbol) => ({
    label: symbol.name,
    insert: symbol.name,
    name: symbol.label,
    detail: t("completion.symbolDetail", {
      kind: symbolKindLabel(symbol.kind),
      line: symbol.line,
    }),
    run: (targetView, targetPos) => {
      const text = `${symbol.name} `;
      targetView.dispatch({
        changes: { from: targetPos, insert: text },
        selection: { anchor: targetPos + text.length },
      });
      targetView.focus();
      openFrontmatterMenu(
        targetView,
        targetPos + text.length,
        styleAttributeItems(app),
        { tabApplies: true, filterable: true },
      );
    },
  }));
  if (items.length > 0) {
    openFrontmatterMenu(view, pos, items, {
      tabApplies: true,
      filterable: true,
    });
  }
}

function styleOption(app?: App): Completion {
  return {
    label: "style",
    type: "keyword",
    detail: keywordDetail("style"),
    apply: (view, _completion, from, to) => {
      const text = "style ";
      view.dispatch({
        changes: { from, to, insert: text },
        selection: { anchor: from + text.length },
      });
      view.focus();
      openStyleSymbolMenu(view, from + text.length, app);
    },
  };
}

function classDefOption(): Completion {
  const base: Completion = {
    label: "classDef",
    type: "keyword",
    detail: keywordDetail("classDef"),
  };
  return snippetCompletionWithIndent(KEYWORD_SNIPPETS.classDef, base);
}

function arrowOptions(diagramType: DiagramType | null): Completion[] {
  return ARROWS.filter((arrow) => isArrowApplicable(arrow, diagramType)).map(
    (label) => ({
      label,
      type: "operator",
      detail: arrowDetail(label, diagramType),
    }),
  );
}

type NamedCompletion = Completion & { name?: string };

const TEMPLATE_OPTIONS: NamedCompletion[] = DIAGRAM_TEMPLATES.map(
  (template) => ({
    label: template.header,
    name: templateLabel(template),
    type: "class",
    detail: t("completion.templateDetail"),
    apply: `${template.header}\n${template.body}`,
  }),
);

function symbolOptions(symbols: MermaidSymbol[]): Completion[] {
  const keywordNames = new Set(KEYWORDS);
  const seen = new Set<string>();
  const options: NamedCompletion[] = [];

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
    });
  }

  return options;
}

export function completeMermaid(
  context: CompletionContext,
  symbols: MermaidSymbol[] = [],
  app?: App,
): CompletionResult | null {
  // A filterable floating menu (note/style chains) already owns the popup.
  if (isFilterSessionActive()) return null;
  const doc = context.state.doc;
  const lineObj = doc.lineAt(context.pos);
  const lineIndex = lineObj.number - 1;
  const getLine = (index: number) => doc.line(index + 1).text;

  // Frontmatter config block: its keys/values are completed by the shared
  // floating menu (frontmatter-tab.ts) in both `.mmd` and Markdown editors,
  // so the native popup stays silent there to avoid two stacked windows.
  const block = findFrontmatterBlock(getLine, doc.lines - 1);
  const inFrontmatter =
    !!block &&
    lineIndex > block.start &&
    (block.end === null || lineIndex < block.end);
  if (inFrontmatter) return null;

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
  const diagramType = diagramTypeForCompletion(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
    lineIndex,
  );

  // Templates go last so a quick Enter/Tab accept picks a keyword rather
  // than replacing the line with a whole template.
  const options = [
    ...KEYWORD_OPTIONS.filter((option) =>
      isKeywordApplicable(option.label, diagramType),
    ),
    ...(isKeywordApplicable("note", diagramType) ? [noteOption()] : []),
    ...(isKeywordApplicable("rect", diagramType) ? [rectOption(app)] : []),
    ...(isKeywordApplicable("style", diagramType) ? [styleOption(app)] : []),
    ...(isKeywordApplicable("classDef", diagramType) ? [classDefOption()] : []),
    ...arrowOptions(diagramType),
    ...symbolOptions(symbols),
    ...(atLineStart
      ? TEMPLATE_OPTIONS.filter((option) =>
          isTemplateApplicable(option.label, diagramType),
        )
      : []),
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
  app?: App,
) {
  return (context: CompletionContext): CompletionResult | null =>
    completeMermaid(context, getSymbols(), app);
}
