import { startCompletion } from "@codemirror/autocomplete";
import { Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { findFrontmatterBlock } from "../analysis/frontmatter";

/**
 * Opens the completion popup as soon as a frontmatter `key:` line is typed,
 * so value candidates appear without typing the first character.
 */
export function frontmatterValueTrigger(): Extension {
  return ViewPlugin.fromClass(
    class {
      update(update: ViewUpdate) {
        if (!update.docChanged) return;

        const view = update.view;
        const selection = view.state.selection.main;
        if (!selection.empty) return;

        const doc = view.state.doc;
        const line = doc.lineAt(selection.from);
        const before = line.text.slice(0, selection.from - line.from);

        // `---` on the first content line: suggest the full config block.
        if (/^-{1,3}$/.test(before)) {
          let firstContent = 1;
          while (
            firstContent <= doc.lines &&
            doc.line(firstContent).text.trim() === ""
          ) {
            firstContent++;
          }
          if (line.number === firstContent) {
            startCompletion(view);
            return;
          }
        }

        const block = findFrontmatterBlock(
          (index) => doc.line(index + 1).text,
          doc.lines - 1,
        );
        if (!block) return;

        const lineIndex = line.number - 1;
        if (lineIndex <= block.start) return;
        if (block.end !== null && lineIndex >= block.end) return;

        // Enter created a new (indented) line inside the block: offer the
        // keys for that indentation level right away.
        let insertedText = "";
        update.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
          insertedText += inserted.toString();
        });
        if (before.trim() === "" && insertedText.includes("\n")) {
          startCompletion(view);
          return;
        }

        if (!/^\s*[\w-]+\s*:\s*$/.test(before)) return;

        startCompletion(view);
      }
    },
  );
}
