import { Extension } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";
import { findDiagramHeader } from "../analysis/diagram-type";
import {
  findFrontmatterBlock,
  firstHeaderLineAfterFrontmatter,
} from "../analysis/frontmatter";

export type StateDiagramTokenKind =
  | "comment"
  | "string"
  | "arrow"
  | "keyword"
  | "number";

export interface StateDiagramToken {
  index: number;
  length: number;
  kind: StateDiagramTokenKind;
}

const TOKEN_RE =
  /("(?:[^"\\]|\\.)*")|(<<(?:fork|join|choice|history|input|output)>>)|(\[\*\]|-->>|---|-\.->|==>|-->|--x|--o|<--|->>|->|--)|(\b(?:stateDiagram(?:-v2)?|state|as|direction|note|end|classDef|class|style|linkStyle|click|title|accTitle|accDescr|hide|empty|description|composite|namespace|LR|RL|TB|BT)\b)|(\b\d+(?:\.\d+)?\b)/g;
const ARROW_RE = /-->>|---|-\.->|==>|-->|--x|--o|<--|->>|->|--/;
const NOTE_RE = /^\s*note\b/;

/** Finds the first occurrence outside double-quoted strings. */
function findOutsideQuotes(text: string, needle: string): number {
  let inQuote = false;
  let escaped = false;
  for (let i = 0; i <= text.length - needle.length; i++) {
    const char = text[i];
    if (inQuote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inQuote = false;
      continue;
    }
    if (char === '"') {
      inQuote = true;
      continue;
    }
    if (text.startsWith(needle, i)) return i;
  }
  return -1;
}

function pushRegexTokens(
  tokens: StateDiagramToken[],
  text: string,
  offset: number,
): void {
  for (const match of text.matchAll(TOKEN_RE)) {
    if (match.index === undefined) continue;
    let kind: StateDiagramTokenKind | null = null;
    if (match[1]) kind = "string";
    else if (match[2]) kind = "keyword";
    else if (match[3]) kind = "arrow";
    else if (match[4]) kind = "keyword";
    else if (match[5]) kind = "number";
    if (!kind) continue;
    tokens.push({
      index: offset + match.index,
      length: match[0].length,
      kind,
    });
  }
}

/**
 * Lightweight syntax tokens for Mermaid state diagrams. The bundled Lezer
 * grammar has no state-diagram parser, so these tokens drive highlighting in
 * both `.mmd` views and Markdown fences.
 */
export function tokenizeStateDiagramLine(line: string): StateDiagramToken[] {
  const tokens: StateDiagramToken[] = [];
  const commentAt = findOutsideQuotes(line, "%%");
  const codeEnd = commentAt >= 0 ? commentAt : line.length;
  const code = line.slice(0, codeEnd);

  // A transition label or note text follows a colon outside quoted strings.
  const colonAt = findOutsideQuotes(code, ":");
  const beforeColon = colonAt >= 0 ? code.slice(0, colonAt) : "";
  const hasTransitionBeforeColon =
    colonAt >= 0 &&
    ARROW_RE.test(beforeColon.replace(/"(?:[^"\\]|\\.)*"/g, ""));
  const labelAt =
    colonAt >= 0 && (hasTransitionBeforeColon || NOTE_RE.test(code))
      ? colonAt
      : -1;

  pushRegexTokens(tokens, labelAt >= 0 ? code.slice(0, labelAt) : code, 0);

  if (labelAt >= 0) {
    tokens.push({ index: labelAt, length: 1, kind: "arrow" });
    const label = code.slice(labelAt + 1);
    const leading = label.length - label.trimStart().length;
    if (label.trim().length > 0) {
      tokens.push({
        index: labelAt + 1 + leading,
        length: label.trimEnd().length - leading,
        kind: "string",
      });
    }
  }

  if (commentAt >= 0) {
    tokens.push({
      index: commentAt,
      length: line.length - commentAt,
      kind: "comment",
    });
  }
  return tokens;
}

const CLASS_BY_KIND: Record<StateDiagramTokenKind, string> = {
  comment: "mm-comment",
  string: "mm-string",
  arrow: "mm-arrow",
  keyword: "mm-keyword",
  number: "mm-number",
};

/** Maps state-diagram tokens to the same CSS classes as Markdown fences. */
export function stateDiagramTokenClass(kind: StateDiagramTokenKind): string {
  return CLASS_BY_KIND[kind];
}

function buildDecorations(view: EditorView): DecorationSet {
  const doc = view.state.doc;
  const header = findDiagramHeader(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );
  if (!header || header.type !== "state") return Decoration.none;

  const block = findFrontmatterBlock(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );
  const firstTokenLine = block ? (block.end ?? doc.lines - 1) + 1 : 0;
  const headerAfterFrontmatter = firstHeaderLineAfterFrontmatter(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );
  const ranges: Array<{ from: number; to: number; deco: Decoration }> = [];

  for (const visible of view.visibleRanges) {
    const firstVisible = doc.lineAt(visible.from).number - 1;
    const lastVisible = doc.lineAt(visible.to).number - 1;
    const fromLine = Math.max(firstTokenLine, firstVisible);
    const toLine = Math.min(doc.lines - 1, lastVisible);
    for (let lineIndex = fromLine; lineIndex <= toLine; lineIndex++) {
      // The frontmatter highlighter already colors the header after a block.
      if (block && header.line === headerAfterFrontmatter) {
        if (lineIndex === header.line) continue;
      }
      const line = doc.line(lineIndex + 1);
      for (const token of tokenizeStateDiagramLine(line.text)) {
        ranges.push({
          from: line.from + token.index,
          to: line.from + token.index + token.length,
          deco: Decoration.mark({
            class: stateDiagramTokenClass(token.kind),
          }),
        });
      }
    }
  }

  return Decoration.set(
    ranges.map((range) => range.deco.range(range.from, range.to)),
    true,
  );
}

/** `.mmd` editor extension: highlights state-diagram syntax. */
export function stateDiagramHighlighting(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    { decorations: (value) => value.decorations },
  );
}
