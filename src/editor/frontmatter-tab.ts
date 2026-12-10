import { indentMore, insertNewlineAndIndent } from "@codemirror/commands";
import { Extension, Prec } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin, ViewUpdate } from "@codemirror/view";
import {
  findFrontmatterBlock,
  FrontmatterCompletion,
  getFrontmatterCompletion,
  keyOptionsFor,
  valueOptionsFor,
} from "../analysis/frontmatter";
import { frontmatterCompletionInFence } from "./fence-frontmatter";
import { configKeyLabel, configValueLabel, t } from "../i18n";
import {
  isInsertGuardActive,
  FrontmatterMenuItem,
  openFrontmatterMenu,
} from "./frontmatter-menu";

export { closeFrontmatterMenu } from "./frontmatter-menu";

function frontmatterAt(
  view: EditorView,
  pos: number,
  scopedToFence: boolean,
): FrontmatterCompletion | null {
  if (scopedToFence) {
    return frontmatterCompletionInFence(view.state, pos);
  }

  const doc = view.state.doc;
  const line = doc.lineAt(pos);
  const block = findFrontmatterBlock(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );
  const lineIndex = line.number - 1;
  const inBlock =
    !!block &&
    lineIndex > block.start &&
    (block.end === null || lineIndex < block.end);
  if (!inBlock) return null;

  return getFrontmatterCompletion(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
    lineIndex,
    pos - line.from,
  );
}

function valueItems(key: string): FrontmatterMenuItem[] {
  return valueOptionsFor(key).map((value) => ({
    label: value,
    insert: value,
    name: configValueLabel(value),
    detail: t("completion.frontmatterValue"),
  }));
}

function menuItems(frontmatter: FrontmatterCompletion): FrontmatterMenuItem[] {
  if (frontmatter.kind === "values") {
    return valueItems(frontmatter.key);
  }
  return keyOptionsFor(frontmatter.parentKey).map((key) => {
    const item: FrontmatterMenuItem = {
      label: `${key}:`,
      insert: `${key}:`,
      name: configKeyLabel(key),
      detail: t("completion.frontmatterKey"),
    };
    const values = valueItems(key);
    if (values.length > 0) {
      item.values = values;
    }
    return item;
  });
}

function openMenuAtCursor(view: EditorView, scopedToFence: boolean): void {
  const pos = view.state.selection.main.from;
  const frontmatter = frontmatterAt(view, pos, scopedToFence);
  if (!frontmatter) return;

  const items = menuItems(frontmatter);
  if (items.length > 0) {
    openFrontmatterMenu(view, pos, items);
  }
}

/**
 * Deterministic input handling for the `--- ... ---` block, identical in
 * Markdown notes (fence-scoped) and the `.mmd` view (document-level):
 * Tab indents then shows the new level's candidates; Enter shows the current
 * level's keys; Space on an empty line shows keys; `:` after theme/look/layout
 * shows value candidates.
 */
export function createFrontmatterInputSupport(
  inMermaid: (view: EditorView, pos: number) => boolean,
  scopedToFence: boolean,
): Extension {
  const inBlock = (view: EditorView, pos: number): boolean =>
    inMermaid(view, pos) && frontmatterAt(view, pos, scopedToFence) !== null;

  return Prec.highest(
    keymap.of([
      {
        key: "Tab",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty || !inBlock(view, selection.from)) return false;

          indentMore(view);
          openMenuAtCursor(view, scopedToFence);
          return true;
        },
      },
      {
        key: "Enter",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty || !inBlock(view, selection.from)) return false;

          insertNewlineAndIndent(view);
          openMenuAtCursor(view, scopedToFence);
          return true;
        },
      },
      {
        key: "Space",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty || !inBlock(view, selection.from)) return false;

          const line = view.state.doc.lineAt(selection.from);
          const before = line.text.slice(0, selection.from - line.from);
          if (before !== "") return false;

          view.dispatch({
            changes: { from: selection.from, insert: " " },
            selection: { anchor: selection.from + 1 },
          });
          openMenuAtCursor(view, scopedToFence);
          return true;
        },
      },
      {
        key: ":",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty || !inBlock(view, selection.from)) return false;

          const line = view.state.doc.lineAt(selection.from);
          const before = line.text.slice(0, selection.from - line.from);
          if (!/^\s*[\w-]+\s*$/.test(before)) return false;

          const key = before.trim();
          if (valueOptionsFor(key).length === 0) return false;

          view.dispatch({
            changes: { from: selection.from, insert: ":" },
            selection: { anchor: selection.from + 1 },
          });
          openMenuAtCursor(view, scopedToFence);
          return true;
        },
      },
    ]),
  );
}

const WORD_BEFORE_RE = /^[ \t]*([A-Za-z_][\w-]*)$/;

/**
 * Markdown notes only: typing a key/value prefix inside the block re-opens
 * the same floating menu, filtered by the typed text. This replaces the
 * EditorSuggest popup so notes never show two stacked suggestion windows.
 */
export function createFrontmatterTypingMenu(
  inMermaid: (view: EditorView, pos: number) => boolean,
  scopedToFence: boolean,
): Extension {
  return ViewPlugin.fromClass(
    class {
      /**
       * IME fix: while a composition is active its keystrokes must not open
       * the menu (they drive the candidate window), but the commit update
       * often carries no doc change — so re-evaluate when composing ends.
       */
      private wasComposing = false;

      update(update: ViewUpdate) {
        const composing = update.view.composing;
        const compositionEnded = this.wasComposing && !composing;
        this.wasComposing = composing;
        if (composing) return;
        if (!update.docChanged && !compositionEnded) return;
        if (isInsertGuardActive()) return;

        const view = update.view;
        const selection = view.state.selection.main;
        if (!selection.empty) return;

        const pos = selection.from;
        if (!inMermaid(view, pos)) return;

        const frontmatter = frontmatterAt(view, pos, scopedToFence);
        if (!frontmatter) return;

        const line = view.state.doc.lineAt(pos);
        const before = line.text.slice(0, pos - line.from);
        const word = WORD_BEFORE_RE.exec(before);
        if (!word) return;

        const typed = word[1].toLowerCase();

        if (frontmatter.kind === "values") {
          const options = valueOptionsFor(frontmatter.key);
          if (options.some((value) => value.toLowerCase() === typed)) return;
        }

        const items = menuItems(frontmatter).filter((item) =>
          item.label.toLowerCase().startsWith(typed),
        );
        if (items.length > 0) {
          openFrontmatterMenu(view, pos, items);
        }
      }
    },
  );
}
