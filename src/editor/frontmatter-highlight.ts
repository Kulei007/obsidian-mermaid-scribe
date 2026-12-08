import { Extension } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";
import { findFrontmatterBlock } from "../analysis/frontmatter";

function buildDecorations(view: EditorView): DecorationSet {
  const doc = view.state.doc;
  const block = findFrontmatterBlock((line) => doc.line(line + 1).text, doc.lines - 1);
  if (!block) return Decoration.none;

  const ranges: Array<{ from: number; to: number; deco: Decoration }> = [];
  const end = block.end ?? doc.lines - 1;

  for (let i = block.start; i <= end; i++) {
    const line = doc.line(i + 1);

    if (line.text.trim() === "---") {
      ranges.push({
        from: line.from,
        to: line.to,
        deco: Decoration.mark({ class: "mm-frontmatter-marker" }),
      });
      continue;
    }

    const keyMatch = /^(\s*)([\w-]+)(\s*:)/.exec(line.text);
    if (keyMatch) {
      const start = line.from + keyMatch[1].length;
      ranges.push({
        from: start,
        to: start + keyMatch[2].length,
        deco: Decoration.mark({ class: "mm-frontmatter-key" }),
      });
    }
  }

  return Decoration.set(
    ranges.map((range) => range.deco.range(range.from, range.to)),
    true,
  );
}

/** Highlights the leading `--- ... ---` mermaid config block in `.mmd` views. */
export function frontmatterHighlighting(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildDecorations(view);
      }

      update(update: ViewUpdate) {
        if (update.docChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    { decorations: (value) => value.decorations },
  );
}
