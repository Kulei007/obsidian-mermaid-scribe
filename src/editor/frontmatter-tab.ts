import { indentMore, insertNewlineAndIndent } from "@codemirror/commands";
import { Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  findFrontmatterBlock,
  FrontmatterCompletion,
  getFrontmatterCompletion,
  keyOptionsFor,
  valueOptionsFor,
} from "../analysis/frontmatter";
import { frontmatterCompletionInFence } from "./fence-frontmatter";
import { configKeyLabel, configValueLabel, t } from "../i18n";
import { FrontmatterMenuItem, openFrontmatterMenu } from "./frontmatter-menu";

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

function menuItems(frontmatter: FrontmatterCompletion): FrontmatterMenuItem[] {
  if (frontmatter.kind === "values") {
    return valueOptionsFor(frontmatter.key).map((value) => ({
      label: value,
      insert: value,
      name: configValueLabel(value),
      detail: t("completion.frontmatterValue"),
    }));
  }
  return keyOptionsFor(frontmatter.parentKey).map((key) => ({
    label: `${key}:`,
    insert: `${key}:`,
    name: configKeyLabel(key),
    detail: t("completion.frontmatterKey"),
  }));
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
