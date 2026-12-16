import type { EditorPosition } from "obsidian";
import type { Completion } from "@codemirror/autocomplete";
import { snippet } from "@codemirror/autocomplete";
import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";

/**
 * VSCode-style keyword snippets with tab-stop placeholders (`${n:text}`).
 * Shared by the `.mmd` native completion (real CM6 snippets) and the
 * Markdown editors (a small placeholder state machine, because EditorSuggest
 * selections cannot use the CM6 snippet extension directly).
 *
 * `rect` and `note` are handled separately (color menu / placement menu).
 */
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

export interface ParsedSnippet {
  /** Template with placeholder defaults filled in. */
  text: string;
  /** Placeholder ranges as offsets into `text`, ordered by tab-stop number. */
  slots: Array<{ offset: number; length: number }>;
}

const PLACEHOLDER_RE = /\$\{(\d+):([^{}]*)\}/g;

export function parseSnippetTemplate(template: string): ParsedSnippet {
  const slots: Array<{ offset: number; length: number; order: number }> = [];
  let text = "";
  let last = 0;
  for (
    let match = PLACEHOLDER_RE.exec(template);
    match;
    match = PLACEHOLDER_RE.exec(template)
  ) {
    text += template.slice(last, match.index);
    slots.push({
      offset: text.length,
      length: match[2].length,
      order: Number(match[1]),
    });
    text += match[2];
    last = match.index + match[0].length;
  }
  text += template.slice(last);

  return {
    text,
    slots: slots
      .map((slot, index) => ({ ...slot, index }))
      .sort((a, b) => a.order - b.order || a.index - b.index)
      .map(({ offset, length }) => ({ offset, length })),
  };
}

const QUOTE_PREFIX_RE = /^(?:[ \t]*>[ \t]?)*/;

/**
 * Aligns a template's continuation lines with the insertion line: keeps the
 * blockquote prefix and indentation so `else` / `end` land under `alt`.
 */
export function withLineAffinity(template: string, lineText: string): string {
  if (!template.includes("\n")) return template;
  const prefix = QUOTE_PREFIX_RE.exec(lineText)?.[0] ?? "";
  const indent = /^[ \t]*/.exec(lineText.slice(prefix.length))?.[0] ?? "";
  if (!prefix && !indent) return template;

  return template
    .split("\n")
    .map((line, index) => {
      if (index === 0 || line.length === 0) return line;
      return `${prefix}${indent}${line}`;
    })
    .join("\n");
}

/**
 * snippetCompletion for the `.mmd` native popup. CM6's `snippet()` already
 * prefixes continuation lines with the base indentation of the insertion
 * line, so the template must stay flat here (pre-indenting would double the
 * indent of `else` / `end` relative to `alt` / `opt`).
 */
export function snippetCompletionWithIndent(
  template: string,
  completion: Completion,
): Completion {
  return {
    ...completion,
    apply: snippet(template),
  };
}

/** Converts relative slot offsets to document positions after insertion. */
function relativeToPos(
  parsed: ParsedSnippet,
  offset: number,
  base: EditorPosition,
): EditorPosition {
  const before = parsed.text.slice(0, offset);
  const lineBreaks = before.split("\n").length - 1;
  if (lineBreaks === 0) {
    return { line: base.line, ch: base.ch + offset };
  }
  return {
    line: base.line + lineBreaks,
    ch: offset - before.lastIndexOf("\n") - 1,
  };
}

export interface SnippetSlotPos {
  line: number;
  ch: number;
  length: number;
}

/** Slots as editor positions, for the Markdown placeholder state machine. */
export function snippetPositions(
  base: EditorPosition,
  parsed: ParsedSnippet,
): SnippetSlotPos[] {
  return parsed.slots.map(({ offset, length }) => {
    const pos = relativeToPos(parsed, offset, base);
    return { line: pos.line, ch: pos.ch, length };
  });
}

interface ActiveSnippetState {
  slots: SnippetSlotPos[];
  index: number;
}

let activeSnippet: ActiveSnippetState | null = null;

export function setActiveSnippet(slots: SnippetSlotPos[]): void {
  activeSnippet = slots.length > 0 ? { slots, index: 0 } : null;
}

export function clearActiveSnippet(): void {
  activeSnippet = null;
}

function slotRange(view: EditorView, slot: SnippetSlotPos) {
  const line = view.state.doc.line(
    Math.min(Math.max(slot.line + 1, 1), view.state.doc.lines),
  );
  const from = line.from + Math.min(Math.max(slot.ch, 0), line.length);
  return { from, to: Math.min(from + slot.length, line.to) };
}

/**
 * Tab / Shift-Tab between the placeholders of the last accepted snippet in a
 * Markdown editor. Returns false (state cleared) when the selection no longer
 * sits on the current placeholder, so normal Tab behavior resumes.
 */
export function handleSnippetTab(view: EditorView, shift: boolean): boolean {
  const state = activeSnippet;
  if (!state) return false;

  const current = state.slots[state.index];
  if (!current) {
    activeSnippet = null;
    return false;
  }
  const range = slotRange(view, current);
  const selection = view.state.selection.main;
  if (selection.from !== range.from || selection.to !== range.to) {
    activeSnippet = null;
    return false;
  }

  const next = shift ? state.index - 1 : state.index + 1;
  if (next < 0) return true;
  if (next >= state.slots.length) {
    const last = slotRange(view, state.slots[state.slots.length - 1]);
    activeSnippet = null;
    view.dispatch({ selection: { anchor: last.to }, scrollIntoView: true });
    return true;
  }

  state.index = next;
  const target = slotRange(view, state.slots[next]);
  view.dispatch({
    selection: { anchor: target.from, head: target.to },
    scrollIntoView: true,
  });
  return true;
}

/** Applies a template at `pos` inside a CM6 view (floating-menu selections). */
export function applySnippetInView(
  view: EditorView,
  pos: number,
  template: string,
): void {
  const line = view.state.doc.lineAt(pos);
  const parsed = parseSnippetTemplate(withLineAffinity(template, line.text));
  const base: EditorPosition = { line: line.number - 1, ch: pos - line.from };
  const slots = snippetPositions(base, parsed);

  view.dispatch({
    changes: { from: pos, insert: parsed.text },
    selection: { anchor: pos + parsed.text.length },
  });
  view.focus();

  activeSnippet = slots.length > 0 ? { slots, index: 0 } : null;
  if (slots.length > 0) {
    const target = slotRange(view, slots[0]);
    view.dispatch({
      selection: { anchor: target.from, head: target.to },
      scrollIntoView: true,
    });
  }
}

let lastFocusedView: EditorView | null = null;

/** The most recently focused Markdown editor, for EditorSuggest selections. */
export function getLastFocusedView(): EditorView | null {
  return lastFocusedView;
}

export function snippetViewTracker(): Extension {
  return ViewPlugin.fromClass(
    class {
      private readonly trackedView: EditorView;

      constructor(view: EditorView) {
        this.trackedView = view;
        lastFocusedView = view;
      }

      update(update: ViewUpdate) {
        if (update.view.hasFocus) {
          lastFocusedView = update.view;
        }
      }

      destroy() {
        if (lastFocusedView === this.trackedView) {
          lastFocusedView = null;
        }
      }
    },
  );
}
