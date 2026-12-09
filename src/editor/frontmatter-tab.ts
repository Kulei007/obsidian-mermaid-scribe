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
import { configKeyLabel, configValueLabel, t } from "../i18n";
import { FrontmatterMenuItem, openFrontmatterMenu } from "./frontmatter-menu";

export { closeFrontmatterMenu } from "./frontmatter-menu";

function isInFrontmatterContent(view: EditorView, pos: number): boolean {
  const doc = view.state.doc;
  const line = doc.lineAt(pos);
  const block = findFrontmatterBlock(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );
  const lineIndex = line.number - 1;
  return (
    !!block &&
    lineIndex > block.start &&
    (block.end === null || lineIndex < block.end)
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

function openMenuAtCursor(view: EditorView): void {
  const doc = view.state.doc;
  const pos = view.state.selection.main.from;
  const line = doc.lineAt(pos);
  const frontmatter = getFrontmatterCompletion(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
    line.number - 1,
    pos - line.from,
  );
  if (!frontmatter) return;

  const items = menuItems(frontmatter);
  if (items.length > 0) {
    openFrontmatterMenu(view, pos, items);
  }
}

/**
 * Deterministic input handling for the `--- ... ---` block, identical in
 * Markdown notes and the `.mmd` view. All triggers are direct key bindings
 * that open the plugin's own floating menu, so they do not depend on
 * EditorSuggest or CodeMirror autocompletion internals:
 * - Tab: indent, then keys/values for the new level.
 * - Enter: new line, then keys for that level.
 * - Space on an empty line: indent one space, then keys.
 * - `:` after a key with known values (theme/look/layout): value candidates.
 */
export function createFrontmatterInputSupport(
  inMermaid: (view: EditorView, pos: number) => boolean,
): Extension {
  return Prec.highest(
    keymap.of([
      {
        key: "Tab",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty) return false;
          if (!inMermaid(view, selection.from)) return false;
          if (!isInFrontmatterContent(view, selection.from)) return false;

          indentMore(view);
          openMenuAtCursor(view);
          return true;
        },
      },
      {
        key: "Enter",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty) return false;
          if (!inMermaid(view, selection.from)) return false;
          if (!isInFrontmatterContent(view, selection.from)) return false;

          insertNewlineAndIndent(view);
          openMenuAtCursor(view);
          return true;
        },
      },
      {
        key: "Space",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty) return false;
          if (!inMermaid(view, selection.from)) return false;
          if (!isInFrontmatterContent(view, selection.from)) return false;

          const line = view.state.doc.lineAt(selection.from);
          const before = line.text.slice(0, selection.from - line.from);
          if (before !== "") return false;

          view.dispatch({
            changes: { from: selection.from, insert: " " },
            selection: { anchor: selection.from + 1 },
          });
          openMenuAtCursor(view);
          return true;
        },
      },
      {
        key: ":",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty) return false;
          if (!inMermaid(view, selection.from)) return false;
          if (!isInFrontmatterContent(view, selection.from)) return false;

          const line = view.state.doc.lineAt(selection.from);
          const before = line.text.slice(0, selection.from - line.from);
          if (!/^\s*[\w-]+\s*$/.test(before)) return false;

          const key = before.trim();
          if (valueOptionsFor(key).length === 0) return false;

          view.dispatch({
            changes: { from: selection.from, insert: ":" },
            selection: { anchor: selection.from + 1 },
          });
          openMenuAtCursor(view);
          return true;
        },
      },
    ]),
  );
}
