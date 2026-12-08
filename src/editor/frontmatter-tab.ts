import { autocompletion, startCompletion } from "@codemirror/autocomplete";
import { Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { getFrontmatterCompletion } from "../analysis/frontmatter";
import { frontmatterCompletion } from "./mermaid-completion";

/**
 * Tab inside the `--- ... ---` block opens the key/value candidates instead
 * of indenting. In Markdown notes (`withAutocompletion`) a dedicated
 * completion instance is added — Obsidian's editor does not provide a
 * CodeMirror autocompletion; the `.mmd` view reuses its existing one.
 */
export function createFrontmatterTabSupport(
  inMermaid: (view: EditorView, pos: number) => boolean,
  withAutocompletion: boolean,
): Extension {
  const tabKeymap = Prec.highest(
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

          startCompletion(view);
          return true;
        },
      },
    ]),
  );

  return withAutocompletion
    ? [tabKeymap, autocompletion({
        override: [frontmatterCompletion],
        activateOnTyping: false,
      })]
    : tabKeymap;
}
