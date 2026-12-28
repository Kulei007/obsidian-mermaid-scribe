import type { EditorPosition } from "obsidian";
import type { Completion } from "@codemirror/autocomplete";
import { snippet } from "@codemirror/autocomplete";
import type { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { KEYWORD_SNIPPETS } from "./completion-model";

export { KEYWORD_SNIPPETS };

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
      if (index === 0) return line;
      // Keep the blockquote marker on blank continuation lines; otherwise a
      // multiline `alt`/`par` snippet leaves the quote at `else`/`end`.
      if (line.length === 0) return prefix ? prefix.trimEnd() : "";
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

/** Editor position just after inserting `text` at `base`. */
export function endPositionAfterText(
  base: EditorPosition,
  text: string,
): EditorPosition {
  const lines = text.split("\n");
  if (lines.length === 1) {
    return { line: base.line, ch: base.ch + text.length };
  }
  return {
    line: base.line + lines.length - 1,
    ch: lines[lines.length - 1].length,
  };
}

interface ActiveField {
  from: number;
  to: number;
}

interface ActiveSnippetState {
  view: EditorView;
  fields: ActiveField[];
  index: number;
  /** Absolute offset just after the inserted snippet text. */
  end: number;
}

// One state per editor view: switching between editors never steals or clears
// another view's placeholder navigation.
let activeSnippets = new WeakMap<EditorView, ActiveSnippetState>();

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function slotToField(view: EditorView, slot: SnippetSlotPos): ActiveField {
  const doc = view.state.doc;
  const line = doc.line(clamp(slot.line + 1, 1, doc.lines));
  const from = line.from + clamp(slot.ch, 0, line.length);
  const to = clamp(from + slot.length, from, line.to);
  return { from, to };
}

function posToOffset(view: EditorView, pos: EditorPosition): number {
  const doc = view.state.doc;
  const line = doc.line(clamp(pos.line + 1, 1, doc.lines));
  return line.from + clamp(pos.ch, 0, line.length);
}

/**
 * Registers the placeholders of a just-applied snippet. Positions are kept as
 * absolute document offsets and updated on every edit, so Tab navigation keeps
 * working after the user types inside the current placeholder. `end` is the
 * absolute offset (or editor position) where the whole snippet ends.
 */
export function setActiveSnippet(
  slots: SnippetSlotPos[],
  view?: EditorView | null,
  end?: number | EditorPosition,
): void {
  if (!view) return;
  if (slots.length === 0) {
    activeSnippets.delete(view);
    return;
  }
  const fields = slots.map((slot) => slotToField(view, slot));
  let endOffset = fields[fields.length - 1].to;
  if (typeof end === "number") {
    endOffset = clamp(end, 0, view.state.doc.length);
  } else if (end) {
    endOffset = posToOffset(view, end);
  }
  activeSnippets.set(view, {
    view,
    fields,
    index: 0,
    end: endOffset,
  });
}

export function clearActiveSnippet(view?: EditorView | null): void {
  if (view) {
    activeSnippets.delete(view);
  } else {
    activeSnippets = new WeakMap<EditorView, ActiveSnippetState>();
  }
}

/**
 * Tab / Shift-Tab between the placeholders of the last accepted snippet.
 * The selection may be the whole placeholder or a caret / selection inside
 * it after editing, so typing a value and pressing Tab still moves to the
 * next placeholder. Returns false (state cleared) when the selection is
 * outside the current placeholder, so normal Tab behavior resumes.
 */
export function handleSnippetTab(view: EditorView, shift: boolean): boolean {
  const state = activeSnippets.get(view);
  if (!state) return false;

  const current = state.fields[state.index];
  if (!current) {
    activeSnippets.delete(view);
    return false;
  }
  const selection = view.state.selection.main;
  if (selection.from < current.from || selection.to > current.to) {
    activeSnippets.delete(view);
    return false;
  }

  const next = shift ? state.index - 1 : state.index + 1;
  if (next < 0) return true;
  if (next >= state.fields.length) {
    const end = clamp(state.end, 0, view.state.doc.length);
    activeSnippets.delete(view);
    view.dispatch({ selection: { anchor: end }, scrollIntoView: true });
    return true;
  }

  state.index = next;
  const target = state.fields[next];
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

  if (slots.length > 0) {
    setActiveSnippet(slots, view, pos + parsed.text.length);
    const target = activeSnippets.get(view)?.fields[0];
    if (!target) return;
    view.dispatch({
      selection: { anchor: target.from, head: target.to },
      scrollIntoView: true,
    });
  } else {
    clearActiveSnippet(view);
  }
}

let lastFocusedViewRef: WeakRef<EditorView> | null = null;

function trackFocusedView(view: EditorView): void {
  lastFocusedViewRef = new WeakRef(view);
}

/** The most recently focused Markdown editor, for EditorSuggest selections. */
export function getLastFocusedView(): EditorView | null {
  const view = lastFocusedViewRef?.deref() ?? null;
  if (!view || !view.dom.isConnected) {
    lastFocusedViewRef = null;
    return null;
  }
  return view;
}

export function snippetViewTracker(): Extension {
  return ViewPlugin.fromClass(
    class {
      private readonly trackedView: EditorView;

      constructor(view: EditorView) {
        this.trackedView = view;
        if (view.hasFocus || !lastFocusedViewRef?.deref()) {
          trackFocusedView(view);
        }
      }

      update(update: ViewUpdate) {
        if (update.view.hasFocus) {
          trackFocusedView(update.view);
        }
        // Keep placeholder ranges in sync with edits (typing inside a field,
        // deletions, newlines) so Tab navigation follows the edited text.
        const active = activeSnippets.get(update.view);
        if (active && update.docChanged) {
          // Undo/redo can remove or relocate the whole snippet. Its mapped
          // field ranges may collapse onto the cursor, making the next Tab
          // look like it was swallowed by placeholder navigation. Drop the
          // navigation state and let normal Tab behavior take over.
          if (
            update.transactions.some(
              (tr) =>
                tr.docChanged &&
                (tr.isUserEvent("undo") || tr.isUserEvent("redo")),
            )
          ) {
            activeSnippets.delete(update.view);
            return;
          }
          let fields = active.fields;
          let end = active.end;
          for (const tr of update.transactions) {
            if (!tr.docChanged) continue;
            const changes = tr.changes;
            fields = fields.map((field) => {
              const from = changes.mapPos(field.from, -1);
              const to = changes.mapPos(field.to, 1);
              return { from: Math.min(from, to), to: Math.max(from, to) };
            });
            end = changes.mapPos(end, 1);
          }
          active.fields = fields;
          active.end = end;
        }
      }

      destroy() {
        if (lastFocusedViewRef?.deref() === this.trackedView) {
          lastFocusedViewRef = null;
        }
        activeSnippets.delete(this.trackedView);
      }
    },
  );
}
