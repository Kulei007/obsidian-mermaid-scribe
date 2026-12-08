import { Extension, Prec } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { isInMermaidContent } from "./mermaid-fence";
import { ColorPickerModal } from "../modals/color-picker-modal";
import { detectColorFormat, formatColor } from "../colors";
import type MermaidScribePlugin from "../main";

/**
 * Obsidian's built-in tag suggester wins over plugin EditorSuggests for `#`,
 * so inside mermaid fences the `#` key opens the color picker directly.
 * Cancelling inserts a plain `#` so manual hex input still works.
 */
export function mdColorPickerKeymap(plugin: MermaidScribePlugin): Extension {
  return Prec.highest(
    keymap.of([
      {
        key: "#",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty) return false;
          const pos = selection.from;
          if (!isInMermaidContent(view.state, pos)) return false;

          const line = view.state.doc.lineAt(pos);
          const format = detectColorFormat(
            line.text.slice(0, pos - line.from),
          );

          new ColorPickerModal(
            plugin.app,
            "",
            (hex) => {
              const insert = formatColor(hex, format);
              view.dispatch({
                changes: { from: pos, insert },
                selection: { anchor: pos + insert.length },
              });
              view.focus();
            },
            () => {
              view.dispatch({
                changes: { from: pos, insert: "#" },
                selection: { anchor: pos + 1 },
              });
              view.focus();
            },
          ).open();
          return true;
        },
      },
    ]),
  );
}
