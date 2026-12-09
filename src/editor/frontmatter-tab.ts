import { indentMore } from "@codemirror/commands";
import { Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  findFrontmatterBlock,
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
 * Tab inside the `--- ... ---` block indents the line first and then opens
 * the key/value candidates for the NEW indentation level (works identically
 * in Markdown notes and the `.mmd` view).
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

          const preDoc = view.state.doc;
          const preLine = preDoc.lineAt(selection.from);
          const preBlock = findFrontmatterBlock(
            (index) => preDoc.line(index + 1).text,
            preDoc.lines - 1,
          );
          const preLineIndex = preLine.number - 1;
          const preInFrontmatter =
            !!preBlock &&
            preLineIndex > preBlock.start &&
            (preBlock.end === null || preLineIndex < preBlock.end);
          if (!preInFrontmatter) return false;

          // Indent first, then resolve the candidates for the new level.
          indentMore(view);

          const doc = view.state.doc;
          const pos = view.state.selection.main.from;
          const line = doc.lineAt(pos);
          const frontmatter = getFrontmatterCompletion(
            (index) => doc.line(index + 1).text,
            doc.lines - 1,
            line.number - 1,
            pos - line.from,
          );

          if (frontmatter) {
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

            if (items.length > 0) {
              openFrontmatterMenu(view, pos, items);
            }
          }

          return true;
        },
      },
    ]),
  );
}

export { closeFrontmatterMenu };
