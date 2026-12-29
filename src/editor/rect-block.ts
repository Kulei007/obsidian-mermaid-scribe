import type { Editor } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { splitQuotePrefix } from "./mermaid-fence";

const RECT_OPENING_RE = /^[ \t]*rect[ \t]+(?:rgba?[ \t]*\([ \t]*)?$/i;
const RECT_WITH_COLOR_RE =
  /^[ \t]*rect[ \t]+rgba?[ \t]*\([^)]*\)[ \t]*$/i;

/**
 * Whether the cursor is at the color slot of a new sequence `rect` block:
 * right after `rect ` or inside its still-unfilled `rgb(` / `rgba(`.
 */
export function isRectColorOpening(beforeCursor: string): boolean {
  return RECT_OPENING_RE.test(splitQuotePrefix(beforeCursor).rest);
}

export interface RectBlockClosing {
  /** Closing lines appended after the picked color. */
  insert: string;
  /** Offset from the insertion point to the caret on the inner blank line. */
  cursorOffset: number;
}

/**
 * Builds the `end` closing for a freshly picked `rect` color. The inner
 * line keeps the blockquote prefix and gets two extra spaces of indentation;
 * `end` aligns with `rect`. Returns null if the caret is not right after a
 * complete color literal or if there is already content after it on the line.
 */
export function rectBlockClosing(
  lineText: string,
  caretCh: number,
): RectBlockClosing | null {
  if (caretCh < 0 || caretCh > lineText.length) return null;
  const before = lineText.slice(0, caretCh);
  const after = lineText.slice(caretCh);
  if (after.trim().length > 0) return null;

  const { prefix, rest } = splitQuotePrefix(before);
  if (!RECT_WITH_COLOR_RE.test(rest)) return null;

  const indent = /^[ \t]*/.exec(rest)?.[0] ?? "";
  const innerLine = `${prefix}${indent}  `;
  const endLine = `${prefix}${indent}end`;
  return {
    insert: `\n${innerLine}\n${endLine}`,
    cursorOffset: 1 + innerLine.length,
  };
}

/** Appends the closing `end` after a rect color pick in a CodeMirror view. */
export function insertRectBlockEnd(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos);
  const closing = rectBlockClosing(line.text, pos - line.from);
  if (!closing) return false;

  view.dispatch({
    changes: { from: pos, to: line.to, insert: closing.insert },
    selection: { anchor: pos + closing.cursorOffset },
  });
  view.focus();
  return true;
}

/** Same closing for Obsidian's `Editor` API (the insert-color command). */
export function closeRectBlockInEditor(editor: Editor): boolean {
  const cursor = editor.getCursor();
  const lineText = editor.getLine(cursor.line);
  const closing = rectBlockClosing(lineText, cursor.ch);
  if (!closing) return false;

  editor.replaceRange(
    closing.insert,
    { line: cursor.line, ch: cursor.ch },
    { line: cursor.line, ch: lineText.length },
  );
  editor.setCursor({ line: cursor.line + 1, ch: closing.cursorOffset - 1 });
  return true;
}
