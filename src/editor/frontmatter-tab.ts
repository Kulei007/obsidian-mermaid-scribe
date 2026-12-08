import { indentMore } from "@codemirror/commands";
import { Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  getFrontmatterCompletion,
  keyOptionsFor,
  valueOptionsFor,
} from "../analysis/frontmatter";
import { configKeyLabel, configValueLabel, t } from "../i18n";
import {
  closeFrontmatterMenu,
  FrontmatterMenuItem,
  openFrontmatterMenu,
} from "./frontmatter-menu";

/**
 * Tab inside the `--- ... ---` block indents the line and opens the
 * key/value candidates in a floating menu (works identically in Markdown
 * notes and the `.mmd` view — no dependency on CodeMirror autocompletion).
 */
export function createFrontmatterTabSupport(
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

          const doc = view.state.doc;
          const line = doc.lineAt(selection.from);
          const frontmatter = getFrontmatterCompletion(
            (index) => doc.line(index + 1).text,
            doc.lines - 1,
            line.number - 1,
            selection.from - line.from,
          );
          if (!frontmatter) return false;

          const items: FrontmatterMenuItem[] =
            frontmatter.kind === "values"
              ? valueOptionsFor(frontmatter.key).map((value) => ({
                  label: value,
                  insert: value,
                  name: configValueLabel(value),
                  detail: t("completion.frontmatterValue"),
                }))
              : keyOptionsFor(frontmatter.parentKey).map((key) => ({
                  label: `${key}:`,
                  insert: `${key}:`,
                  name: configKeyLabel(key),
                  detail: t("completion.frontmatterKey"),
                }));
          if (items.length === 0) return false;

          indentMore(view);
          openFrontmatterMenu(view, view.state.selection.main.from, items);
          return true;
        },
      },
    ]),
  );
}

export { closeFrontmatterMenu };
