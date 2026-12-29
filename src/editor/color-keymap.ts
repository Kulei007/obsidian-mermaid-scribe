import { closeCompletion } from "@codemirror/autocomplete";
import { Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { isInMermaidContent } from "./mermaid-fence";
import { openColorMenu } from "./color-menu";
import { isInFrontmatterAt } from "./frontmatter-tab";
import { ColorFormat, detectColorFormat } from "../colors";
import type MermaidScribePlugin from "../main";
import { insertRectBlockEnd, isRectColorOpening } from "./rect-block";

/**
 * Unified color entry for mermaid code in both Markdown notes and `.mmd`
 * files: `#` opens the swatch menu, and `(` typed right after `rgb`/`rgba`
 * is inserted together with the components menu. Both use the same floating
 * menu (see `color-menu.ts`).
 */
export function createColorKeymap(
  plugin: MermaidScribePlugin,
  inMermaid: (view: EditorView, pos: number) => boolean,
  scopedToFence = false,
): Extension {
  return Prec.highest(
    keymap.of([
      {
        key: "#",
        run: (view) => {
          // A non-empty selection is allowed: picking a color replaces it
          // (e.g. a selected snippet placeholder like `#DAE8FC`).
          const selection = view.state.selection.main;
          const pos = selection.from;
          if (!inMermaid(view, pos)) return false;

          const line = view.state.doc.lineAt(pos);
          const before = line.text.slice(0, pos - line.from);
          const format = detectColorFormat(before);
          const finishRect = isRectColorOpening(before);

          // The completion popup may still be open from typing: close it so
          // the color menu is not stacked on top of a second window.
          closeCompletion(view);
          openColorMenu({
            app: plugin.app,
            view,
            pos,
            format,
            mode: "full",
            showManualHash: format === "hex",
            quote: format === "hex" && isInFrontmatterAt(view, pos, scopedToFence),
            onPicked: finishRect
              ? (nextPos) => {
                  insertRectBlockEnd(view, nextPos);
                }
              : undefined,
          });
          return true;
        },
      },
      {
        key: "(",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty) return false;
          const pos = selection.from;
          if (!inMermaid(view, pos)) return false;

          const line = view.state.doc.lineAt(pos);
          const before = line.text.slice(0, pos - line.from);
          if ((before.match(/"/g) ?? []).length % 2 === 1) return false;

          const match = /(?:^|[^\w])(rgba?)[ \t]*$/i.exec(before);
          if (!match) return false;

          const format: ColorFormat = /^rgba$/i.test(match[1]) ? "rgba" : "rgb";
          const finishRect = isRectColorOpening(`${before}(`);
          view.dispatch({
            changes: { from: pos, insert: "(" },
            selection: { anchor: pos + 1 },
          });
          closeCompletion(view);
          openColorMenu({
            app: plugin.app,
            view,
            pos: pos + 1,
            format,
            mode: "components",
            onPicked: finishRect
              ? (nextPos) => {
                  insertRectBlockEnd(view, nextPos);
                }
              : undefined,
          });
          return true;
        },
      },
    ]),
  );
}

/** Keymap scoped to mermaid fences inside Markdown editors. */
export function mdColorKeymap(plugin: MermaidScribePlugin): Extension {
  return createColorKeymap(
    plugin,
    (view, pos) => isInMermaidContent(view.state, pos),
    true,
  );
}
