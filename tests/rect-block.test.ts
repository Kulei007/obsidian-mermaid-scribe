import test from "node:test";
import assert from "node:assert/strict";
import type { Editor, EditorPosition } from "obsidian";
import type { EditorView } from "@codemirror/view";
import {
  closeRectBlockInEditor,
  insertRectBlockEnd,
  isRectColorOpening,
  rectBlockClosing,
} from "../src/editor/rect-block";

function fakeCmView(initial: string) {
  let text = initial;
  let anchor = 0;
  const lineAt = (pos: number) => {
    const lines = text.split("\n");
    let from = 0;
    for (let index = 0; index < lines.length; index++) {
      const lineText = lines[index] ?? "";
      const to = from + lineText.length;
      if (pos <= to || index === lines.length - 1) {
        return { from, to, length: lineText.length, text: lineText, number: index + 1 };
      }
      from = to + 1;
    }
    throw new Error("position out of range");
  };
  const view = {
    get state() {
      return { doc: { lineAt } };
    },
    dispatch(spec: {
      changes?: { from: number; to?: number; insert: string };
      selection?: { anchor: number };
    }) {
      if (spec.changes) {
        const { from, to = from, insert } = spec.changes;
        text = text.slice(0, from) + insert + text.slice(to);
      }
      if (spec.selection) anchor = spec.selection.anchor;
    },
    focus() {},
  };
  return {
    view: view as unknown as EditorView,
    text: () => text,
    cursor: () => anchor,
  };
}

function fakeObsidianEditor(initialLines: string[], caret: { line: number; ch: number }) {
  const lines = [...initialLines];
  let cursor = { ...caret };
  const editor = {
    getCursor: () => ({ ...cursor }),
    getLine: (line: number) => lines[line] ?? "",
    replaceRange(
      replacement: string,
      from: EditorPosition,
      to: EditorPosition = from,
    ) {
      const line = lines[from.line] ?? "";
      const merged =
        line.slice(0, from.ch) + replacement + line.slice(to.ch);
      const replacementLines = merged.split("\n");
      const count = to.line - from.line + 1;
      lines.splice(from.line, count, ...replacementLines);
    },
    setCursor(position: EditorPosition) {
      cursor = { ...position };
    },
  };
  return {
    editor: editor as unknown as Editor,
    lines: () => [...lines],
    cursor: () => ({ ...cursor }),
  };
}

void test("recognizes a new rect color opening without matching completed colors", () => {
  assert.equal(isRectColorOpening("  rect "), true);
  assert.equal(isRectColorOpening("  rect rgb("), true);
  assert.equal(isRectColorOpening("  rect rgba(  "), true);
  assert.equal(isRectColorOpening(">   rect rgba("), true);
  assert.equal(isRectColorOpening("  rect rgba(218, 232, 252, 1)"), false);
  assert.equal(isRectColorOpening("  rect rgba(218"), false);
  assert.equal(isRectColorOpening("  rect"), false);
  assert.equal(isRectColorOpening("  A->>B: rect "), false);
});

void test("builds an indented end closure for a picked rect color", () => {
  const plain = rectBlockClosing("rect rgba(218, 232, 252, 1)", 27);
  assert.deepEqual(plain, {
    insert: "\n  \nend",
    cursorOffset: 3,
  });

  const indentedLine = "  rect rgba(218, 232, 252, 1)";
  const indented = rectBlockClosing(indentedLine, indentedLine.length);
  assert.deepEqual(indented, {
    insert: "\n    \n  end",
    cursorOffset: 5,
  });

  const quotedLine = ">   rect rgb(218, 232, 252)";
  const quoted = rectBlockClosing(quotedLine, quotedLine.length);
  assert.deepEqual(quoted, {
    insert: "\n>     \n>   end",
    cursorOffset: 7,
  });
});

void test("does not append a closure when content follows the color or cursor is inside it", () => {
  assert.equal(
    rectBlockClosing("  rect rgba(218, 232, 252, 1)", 15),
    null,
  );
  assert.equal(
    rectBlockClosing("  rect rgba(218, 232, 252, 1) A->>B: hi", 29),
    null,
  );
  const otherLine = "  A->>B: rect rgba(1, 2, 3, 1)";
  assert.equal(rectBlockClosing(otherLine, otherLine.length), null);
  assert.deepEqual(
    rectBlockClosing("  rect rgba(218, 232, 252, 1)   ", 29),
    { insert: "\n    \n  end", cursorOffset: 5 },
  );
});

void test("insertRectBlockEnd appends the block closure and leaves the caret inside", () => {
  const before = "sequenceDiagram\n  rect rgba(218, 232, 252, 1)";
  const target = fakeCmView(before);
  assert.equal(insertRectBlockEnd(target.view, before.length), true);
  assert.equal(
    target.text(),
    "sequenceDiagram\n  rect rgba(218, 232, 252, 1)\n    \n  end",
  );
  assert.equal(
    target.cursor(),
    "sequenceDiagram\n  rect rgba(218, 232, 252, 1)\n    ".length,
  );
});

void test("insertRectBlockEnd keeps blockquote markers on both new lines", () => {
  const before = ">   rect rgb(218, 232, 252)";
  const target = fakeCmView(before);
  assert.equal(insertRectBlockEnd(target.view, before.length), true);
  assert.equal(target.text(), ">   rect rgb(218, 232, 252)\n>     \n>   end");
});

void test("closeRectBlockInEditor appends the same closure through the Obsidian editor API", () => {
  const line = "  rect rgba(218, 232, 252, 1)";
  const target = fakeObsidianEditor([line], { line: 0, ch: line.length });
  assert.equal(closeRectBlockInEditor(target.editor), true);
  assert.deepEqual(target.lines(), [line, "    ", "  end"]);
  assert.deepEqual(target.cursor(), { line: 1, ch: 4 });
});
