import test from "node:test";
import assert from "node:assert/strict";
import type { EditorView } from "@codemirror/view";
import {
  applySnippetInView,
  endPositionAfterText,
  handleSnippetTab,
  parseSnippetTemplate,
  setActiveSnippet,
  snippetPositions,
  withLineAffinity,
} from "../src/editor/snippets";

void test("parses placeholders and orders slots by tab stop", () => {
  const parsed = parseSnippetTemplate("alt ${1:condition}\n\n${2:else}\n\nend");
  assert.equal(parsed.text, "alt condition\n\nelse\n\nend");
  assert.deepEqual(parsed.slots, [
    { offset: 4, length: 9 },
    { offset: 15, length: 4 },
  ]);

  const reversed = parseSnippetTemplate("${2:Bob} ${1:Alice}");
  assert.equal(reversed.text, "Bob Alice");
  assert.deepEqual(reversed.slots, [
    { offset: 4, length: 5 },
    { offset: 0, length: 3 },
  ]);
});

void test("snippet positions and end position handle multiline text", () => {
  const parsed = parseSnippetTemplate("alt ${1:x}\n\nelse\n\nend");
  assert.deepEqual(snippetPositions({ line: 2, ch: 4 }, parsed), [
    { line: 2, ch: 8, length: 1 },
  ]);
  assert.deepEqual(endPositionAfterText({ line: 2, ch: 4 }, parsed.text), {
    line: 6,
    ch: 3,
  });
  assert.deepEqual(endPositionAfterText({ line: 2, ch: 4 }, "abc"), {
    line: 2,
    ch: 7,
  });
});

void test("withLineAffinity keeps blockquote markers on blank continuation lines", () => {
  const template = "alt ${1:condition}\n\nelse\n\nend";
  assert.equal(
    withLineAffinity(template, "> "),
    "alt ${1:condition}\n>\n> else\n>\n> end",
  );
  assert.equal(
    withLineAffinity(template, "    "),
    "alt ${1:condition}\n\n    else\n\n    end",
  );
  assert.equal(withLineAffinity("participant ${1:A}", "> "), "participant ${1:A}");
});

interface FakeView {
  view: EditorView;
  text(): string;
  selection(): { from: number; to: number };
  setSelection(from: number, to?: number): void;
}

function fakeView(initial: string): FakeView {
  let text = initial;
  let selection = { from: 0, to: 0 };
  const makeDoc = () => {
    const lines = text.split("\n");
    const offsets: number[] = [];
    let offset = 0;
    for (const line of lines) {
      offsets.push(offset);
      offset += line.length + 1;
    }
    return {
      lines: lines.length,
      length: text.length,
      lineAt(position: number) {
        let index = 0;
        while (index + 1 < offsets.length && (offsets[index + 1] ?? 0) <= position) {
          index++;
        }
        const lineText = lines[index] ?? "";
        const from = offsets[index] ?? text.length;
        return {
          from,
          to: from + lineText.length,
          length: lineText.length,
          text: lineText,
          number: index + 1,
        };
      },
      line(number: number) {
        const index = number - 1;
        const lineText = lines[index] ?? "";
        const from = offsets[index] ?? text.length;
        return {
          from,
          to: from + lineText.length,
          length: lineText.length,
          text: lineText,
          number,
        };
      },
    };
  };
  const state = {
    get doc() {
      return makeDoc();
    },
    get selection() {
      return { main: { from: selection.from, to: selection.to } };
    },
  };
  const view = {
    state,
    dom: { isConnected: true },
    dispatch(spec: {
      changes?: { from: number; to?: number; insert: string };
      selection?: { anchor: number; head?: number };
    }) {
      if (spec.changes) {
        const { from, insert } = spec.changes;
        const to = spec.changes.to ?? from;
        text = text.slice(0, from) + insert + text.slice(to);
      }
      if (spec.selection) {
        selection = {
          from: spec.selection.anchor,
          to: spec.selection.head ?? spec.selection.anchor,
        };
      }
    },
    focus() {},
  };
  return {
    view: view as unknown as EditorView,
    text: () => text,
    selection: () => selection,
    setSelection(from: number, to = from) {
      selection = { from, to };
    },
  };
}

void test("placeholder tab navigation is per view and finishes at the snippet end", () => {
  const first = fakeView("01234567890123456789");
  const second = fakeView("abcdefghijklmnopqrst");
  setActiveSnippet(
    [
      { line: 0, ch: 4, length: 3 },
      { line: 0, ch: 8, length: 2 },
    ],
    first.view,
    { line: 0, ch: 12 },
  );
  first.setSelection(5);
  assert.equal(handleSnippetTab(first.view, false), true);
  assert.deepEqual(first.selection(), { from: 8, to: 10 });
  assert.equal(handleSnippetTab(second.view, false), false);
  assert.equal(handleSnippetTab(first.view, false), true);
  assert.deepEqual(first.selection(), { from: 12, to: 12 });
  assert.equal(handleSnippetTab(first.view, false), false);
});

void test("applying a snippet selects its first placeholder and Tab leaves the insertion end", () => {
  const target = fakeView("    ");
  applySnippetInView(target.view, 4, "alt ${1:condition}\n\nelse\n\nend");
  assert.equal(
    target.text(),
    "    alt condition\n\n    else\n\n    end",
  );
  assert.deepEqual(target.selection(), { from: 8, to: 17 });
  assert.equal(handleSnippetTab(target.view, false), true);
  assert.deepEqual(target.selection(), {
    from: target.text().length,
    to: target.text().length,
  });
});
