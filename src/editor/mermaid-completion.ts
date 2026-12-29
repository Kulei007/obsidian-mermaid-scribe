import {
  Completion,
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import {
  keywordDetail,
  symbolKindLabel,
  t,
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
  findDiagramHeader,
  DiagramType,
  diagramTypeForCompletion,
} from "../analysis/diagram-type";
import {
  getCachedMermaidFences,
  stripQuotePrefix,
} from "./mermaid-fence";
import {
  buildCompletionCandidates,
  STYLE_COLOR_VALUES,
  STYLE_PROPERTIES,
  CompletionCandidate,
  rankCompletionCandidates,
  type StyleProperty,
} from "./completion-model";
import {
  completionTokenAtEnd,
  contextBeforeInLines,
  getCompletionContextState,
} from "./completion-context";
import {
  buildQueryCandidates,
  isGuardExemptQuery,
  resolveCompletionQuery,
  targetKindsFor,
} from "./completion-query";
import {
  completionDetail,
  completionDisplayName,
} from "./completion-present";
import {
  parseSnippetTemplate,
  snippetCompletionWithIndent,
} from "./snippets";
import { insertRectBlockEnd } from "./rect-block";

export { ARROWS, KEYWORDS } from "./completion-model";

const KIND_TO_COMPLETION: Record<SymbolKind, string> = {
  node: "variable",
  subgraph: "namespace",
  participant: "variable",
  class: "class",
  member: "property",
  entity: "type",
  state: "enum",
  section: "variable",
  task: "variable",
  slice: "variable",
  commit: "variable",
  branch: "variable",
  category: "variable",
  series: "variable",
  service: "variable",
  group: "variable",
  item: "variable",
};

import type { App } from "obsidian";
import { openColorMenu } from "./color-menu";
import {
  FrontmatterMenuItem,
  isFilterSessionActive,
  openFrontmatterMenu,
} from "./frontmatter-menu";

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
  const item = (
    label: string,
    template: string,
    showMultiName = false,
  ): FrontmatterMenuItem => ({
    label,
    insert: label,
    name: showMultiName ? multiName : undefined,
    detail,
    run: (view, pos) => {
      applyNotePosition(view, pos, template, diagramType);
    },
  });
  // State diagrams only support `left of` / `right of`, and both accept a
  // multi-line body closed by `end note`.
  if (diagramType === "state") {
    return [
      item("right of", "right of ${1:A}: ${2:text}"),
      item("right of", "right of ${1:A}\n  ${2:text}\nend note", true),
      item("left of", "left of ${1:A}: ${2:text}"),
      item("left of", "left of ${1:A}\n  ${2:text}\nend note", true),
    ];
  }
  return [
    item("over", "over ${1:A,B}: ${2:text}"),
    item("right of", "right of ${1:A}: ${2:text}"),
    item("left of", "left of ${1:A}: ${2:text}"),
  ];
}

function applyNotePosition(
  view: EditorView,
  pos: number,
  template: string,
  diagramType: DiagramType | null,
): void {
  const parsed = parseSnippetTemplate(template);
  const target = parsed.slots[0];
  const targetFrom = pos + (target?.offset ?? 0);
  const targetTo = targetFrom + (target?.length ?? 0);
  view.dispatch({
    changes: { from: pos, insert: parsed.text },
    selection: {
      anchor: targetFrom,
      head: targetTo > targetFrom ? targetTo : targetFrom,
    },
  });
  view.focus();
  if (target) openNoteTargetMenu(view, targetFrom, targetTo, diagramType);
}

function openNoteTargetMenu(
  view: EditorView,
  from: number,
  to: number,
  diagramType: DiagramType | null,
): void {
  const allowed = targetKindsFor(diagramType);
  if (!allowed || allowed.length === 0) return;
  const allowedKinds = new Set(allowed);
  const symbols = symbolsAround(view, from).filter(
    (symbol) =>
      symbol.kind !== "member" && allowedKinds.has(symbol.kind),
  );
  const items: FrontmatterMenuItem[] = symbols.map((symbol) => ({
    label: symbol.name,
    insert: symbol.name,
    name: symbol.label,
    detail: t("completion.symbolDetail", {
      kind: symbolKindLabel(symbol.kind),
      line: symbol.line,
    }),
  }));
  if (items.length === 0) return;
  openFrontmatterMenu(view, to, items, {
    tabApplies: true,
    filterable: true,
    replaceRange: { from, to },
  });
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
      onPicked: (nextPos) => {
        insertRectBlockEnd(view, nextPos);
      },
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
          onPicked: (nextPos) => {
            insertRectBlockEnd(view, nextPos);
          },
        });
      }
    },
  };
}

/**
 * Opens the style-property menu and, after choosing a property, continues
 * into its value list or the color picker. Choosing a value re-opens the
 * property list so several declarations can be chained with commas.
 */
function openStyleValueMenu(
  view: EditorView,
  pos: number,
  property: StyleProperty,
  app?: App,
): void {
  const values = property.color
    ? STYLE_COLOR_VALUES.map((entry) => entry.value)
    : (property.values ?? []);
  const items: FrontmatterMenuItem[] = values.map((value) => ({
    label: value,
    insert: value,
    detail: t("completion.styleValue"),
    run: (targetView, targetPos) => {
      targetView.dispatch({
        changes: { from: targetPos, insert: value },
        selection: { anchor: targetPos + value.length },
      });
      targetView.focus();
      openStylePropertyMenu(
        targetView,
        targetPos + value.length,
        app,
        [property.name],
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

/** Continues a chosen property into a color picker or enumerated values. */
function openStyleFollowUp(
  view: EditorView,
  pos: number,
  property: StyleProperty,
  app?: App,
): void {
  if (property.color) {
    if (app) {
      openColorMenu({
        app,
        view,
        pos,
        format: "hex",
        mode: "full",
        onPicked: (nextPos) => {
          openStylePropertyMenu(view, nextPos, app, [property.name]);
        },
      });
    } else {
      openStyleValueMenu(view, pos, property, app);
    }
    return;
  }
  if (property.values && property.values.length > 0) {
    openStyleValueMenu(view, pos, property, app);
  }
}

/** Inserts a style property, adding a separator if it follows a value. */
export function applyStyleProperty(
  view: EditorView,
  from: number,
  to: number,
  property: StyleProperty,
  app?: App,
): void {
  const before =
    from > 0 ? view.state.doc.sliceString(Math.max(0, from - 1), from) : "";
  const separator = before && !/[\s,;]/.test(before) ? ", " : "";
  const insert = `${separator}${property.name}`;
  const anchor = from + insert.length;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor },
  });
  view.focus();
  openStyleFollowUp(view, anchor, property, app);
}

export function openStylePropertyMenu(
  view: EditorView,
  pos: number,
  app?: App,
  usedProperties: string[] = [],
): void {
  const detail = t("completion.styleAttribute");
  const used = new Set(usedProperties);
  // Exclude every property already present in the current declaration, not
  // only the one that was just picked, so chained declarations stay unique.
  const line = view.state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);
  const declaration =
    /(?:classDef|style|linkStyle)[ \t]+\S+[ \t]+([^\n]*)$/i.exec(before);
  if (declaration) {
    for (const match of declaration[1].matchAll(
      /([A-Za-z][\w-]*)[ \t]*:/g,
    )) {
      // STYLE_PROPERTIES names include the trailing colon (`fill:`).
      used.add(`${match[1]}:`);
    }
  }
  const items: FrontmatterMenuItem[] = STYLE_PROPERTIES.filter(
    (property) => !used.has(property.name),
  ).map((property) => ({
    label: property.name,
    insert: property.name,
    name: property.aliases?.join(" / "),
    detail,
    run: (targetView, targetPos) => {
      applyStyleProperty(targetView, targetPos, targetPos, property, app);
    },
  }));
  if (items.length > 0) {
    openFrontmatterMenu(view, pos, items, {
      tabApplies: true,
      filterable: true,
    });
  }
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
      openStylePropertyMenu(targetView, targetPos + text.length, app);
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

type NamedCompletion = Completion & { name?: string };

function completionForCandidate(
  candidate: CompletionCandidate,
  diagramType: DiagramType | null,
  app?: App,
): NamedCompletion {
  const base: NamedCompletion = {
    label:
      candidate.group === "color-picker"
        ? t("color.moreColors")
        : candidate.label,
    type:
      candidate.kind === "keyword"
        ? "keyword"
        : candidate.kind === "arrow"
          ? "operator"
          : candidate.kind === "template"
            ? "class"
            : candidate.kind === "property"
              ? "property"
              : candidate.kind === "value" || candidate.kind === "direction"
                ? "text"
            : KIND_TO_COMPLETION[candidate.symbol?.kind as SymbolKind] ??
              "variable",
    name: completionDisplayName(candidate),
    detail: completionDetail(candidate, diagramType),
  };

  if (candidate.group === "style-property" && candidate.styleProperty) {
    const property = candidate.styleProperty;
    base.apply = (view, _completion, from, to) => {
      applyStyleProperty(view, from, to, property, app);
    };
    return base;
  }
  if (candidate.group === "color-picker" && candidate.styleProperty) {
    const property = candidate.styleProperty;
    base.apply = (view, _completion, from, to) => {
      if (!app) return;
      openColorMenu({
        app,
        view,
        pos: from,
        format: "hex",
        mode: "full",
        replaceRange: { from, to },
        onPicked: (nextPos) => {
          openStylePropertyMenu(view, nextPos, app, [property.name]);
        },
      });
    };
    return base;
  }
  if (candidate.group === "style-value" && candidate.styleProperty) {
    const property = candidate.styleProperty;
    const insert = candidate.insert;
    base.apply = (view, _completion, from, to) => {
      const anchor = from + insert.length;
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor },
      });
      view.focus();
      openStylePropertyMenu(view, anchor, app, [property.name]);
    };
    return base;
  }
  if (candidate.kind === "symbol" || candidate.kind === "arrow") {
    return base;
  }
  if (candidate.kind === "template" && candidate.template) {
    base.apply = candidate.insert;
    return base;
  }
  if (candidate.kind === "keyword") {
    if (candidate.action === "note") return noteOption();
    if (candidate.action === "rect") return rectOption(app);
    if (candidate.action === "style") return styleOption(app);
    return candidate.snippet
      ? snippetCompletionWithIndent(candidate.snippet, base)
      : base;
  }
  // init keys/values and direction insert their plain text.
  base.apply = candidate.insert;
  return base;
}

export function completeMermaid(
  context: CompletionContext,
  symbols: MermaidSymbol[] = [],
  app?: App,
): CompletionResult | null {
  return completeMermaidWithSymbols(context, () => symbols, app);
}

function completeMermaidWithSymbols(
  context: CompletionContext,
  getSymbols: () => MermaidSymbol[],
  app?: App,
): CompletionResult | null {
  // A filterable floating menu (note/style chains) already owns the popup.
  if (isFilterSessionActive()) return null;
  const doc = context.state.doc;
  const lineObj = doc.lineAt(context.pos);
  const lineIndex = lineObj.number - 1;
  const getLine = (index: number) => doc.line(index + 1).text;
  const allLines: string[] = [];
  for (let i = 0; i < doc.lines; i++) allLines.push(getLine(i));

  const fence = getCachedMermaidFences(doc).find(
    (item) => context.pos >= item.contentFrom && context.pos <= item.contentTo,
  );
  let contentLines = allLines;
  let localLine = lineIndex;
  let localCh = context.pos - lineObj.from;
  let localBefore = lineObj.text.slice(0, localCh);
  let guardLines = allLines;
  let guardLine = lineIndex;
  let guardCh = localCh;

  if (fence) {
    contentLines = [];
    for (
      let i = fence.contentStartLine;
      i <= fence.contentEndLine;
      i++
    ) {
      contentLines.push(stripQuotePrefix(getLine(i), fence.quoteDepth).rest);
    }
    localLine = lineIndex - fence.contentStartLine;
    const stripped = stripQuotePrefix(lineObj.text, fence.quoteDepth);
    localCh = Math.max(
      0,
      Math.min(stripped.rest.length, localCh - stripped.prefix.length),
    );
    localBefore = stripped.rest.slice(0, localCh);
    guardLines = contentLines;
    guardLine = localLine;
    guardCh = localCh;
  } else {
    // In `.mmd` the config block sits above the diagram header; start syntax
    // tracking at the header so YAML punctuation cannot poison the scanner.
    const header = findDiagramHeader(getLine, lineIndex);
    const startLine =
      header && header.line <= lineIndex ? header.line : 0;
    guardLines = allLines.slice(startLine, lineIndex + 1);
    guardLine = lineIndex - startLine;
    guardCh = localCh;
  }

  // Frontmatter config block: its keys/values are completed by the shared
  // floating menu (frontmatter-tab.ts), so the native popup stays silent here.
  const block = findFrontmatterBlock(getLine, doc.lines - 1);
  const inDocFrontmatter =
    !!block &&
    lineIndex > block.start &&
    (block.end === null || lineIndex <= block.end);
  const localBlock = findFrontmatterBlock(
    (index) => contentLines[index] ?? "",
    contentLines.length - 1,
  );
  const inLocalFrontmatter =
    !!localBlock &&
    localLine > localBlock.start &&
    (localBlock.end === null || localLine <= localBlock.end);
  if (inDocFrontmatter || inLocalFrontmatter) return null;

  // Typing `---` on the first content line offers the full config block.
  const dash = /^-{1,3}$/.exec(localBefore);
  if (dash) {
    let isFirstContentLine: boolean;
    if (fence) {
      isFirstContentLine = contentLines
        .slice(0, localLine)
        .every((line) => line.trim() === "");
    } else {
      let firstContent = 0;
      while (
        firstContent < doc.lines &&
        doc.line(firstContent + 1).text.trim() === ""
      ) {
        firstContent++;
      }
      isFirstContentLine = lineIndex === firstContent;
    }
    if (isFirstContentLine) {
      return {
        from: context.pos - dash[0].length,
        options: [
          {
            label: "---",
            detail: t("completion.frontmatterSnippet"),
            apply: FRONTMATTER_SNIPPET,
          },
        ],
        filter: false,
      };
    }
  }

  const diagramType = diagramTypeForCompletion(
    (index) => contentLines[index] ?? "",
    contentLines.length - 1,
    localLine,
  );
  const special = resolveCompletionQuery({
    before: localBefore,
    diagramType,
  });

  let candidates: CompletionCandidate[];
  let query: string;
  let fromOffset: number;
  if (special) {
    if (!isGuardExemptQuery(special)) {
      const contextText = contextBeforeInLines(guardLines, guardLine, guardCh);
      if (!getCompletionContextState(contextText).allowed) return null;
    }
    candidates = buildQueryCandidates(special, {
      diagramType,
      symbols: getSymbols(),
      includeColorPicker: !!app,
    });
    query = special.query;
    fromOffset = special.fromOffset;
  } else {
    const contextText = contextBeforeInLines(guardLines, guardLine, guardCh);
    if (!getCompletionContextState(contextText).allowed) return null;
    let token = completionTokenAtEnd(localBefore);
    if (!token) {
      if (!context.explicit) return null;
      token = { query: "", fromOffset: localBefore.length, kind: "word" };
    }
    candidates = buildCompletionCandidates({
      diagramType,
      symbols: getSymbols(),
      atLineStart: localBefore.slice(0, token.fromOffset).trim() === "",
    });
    query = token.query;
    fromOffset = token.fromOffset;
  }
  const ranked = rankCompletionCandidates(candidates, query);
  if (ranked.length === 0) return null;
  const options = ranked.map((candidate) =>
    completionForCandidate(candidate, diagramType, app),
  );

  return {
    from: context.pos - localBefore.length + fromOffset,
    options,
    filter: false,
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
    completeMermaidWithSymbols(context, getSymbols, app);
}
