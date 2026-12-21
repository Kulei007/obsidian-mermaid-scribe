import { EditorState, Extension, Facet, Prec } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { getCachedMermaidFences } from "./mermaid-fence";

/** Normalize external clipboard line endings before Mermaid sees the text. */
export function normalizeMermaidClipboardText(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function isMermaidPasteTarget(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  return getCachedMermaidFences(state.doc).some((fence) => {
    // Only actual content lines belong to the diagram. A closed fence with no
    // content line (```mermaid immediately followed by ```) has no content
    // offset range; treating its closing fence line as a target would paste
    // text in front of the closing marker and break the fence.
    if (fence.contentStartLine > fence.contentEndLine) return false;
    // Include the line break after the last content line, but not the
    // closing fence itself (selecting a whole code block often includes it).
    return (
      from >= fence.contentFrom &&
      from <= fence.contentTo &&
      to <= fence.contentTo + 1
    );
  });
}

type MermaidPasteScope = (
  state: EditorState,
  from: number,
  to: number,
) => boolean;

type ClipboardPasteHook = (
  view: EditorView,
  data: DataTransfer,
  plainText: string,
) => boolean;

// Obsidian's bundled CodeMirror also exposes clipboard concerns that are not
// part of the upstream @codemirror/view typings yet.
interface ClipboardAwareEditorView {
  clipboardPasteHook?: Facet<ClipboardPasteHook>;
}

/**
 * Normalize plain-text paste in CodeMirror's clipboard-input pipeline. When
 * Obsidian exposes its paste hook, Markdown also handles rich clipboard data
 * ahead of Obsidian's Markdown/HTML conversion. Without a scope the whole
 * editor is Mermaid (`.mmd`); Markdown passes a fence-aware predicate.
 */
export function mermaidClipboardNormalization(
  inMermaid?: MermaidPasteScope,
): Extension {
  const filter = EditorView.clipboardInputFilter.of((text, state) => {
    if (!text.includes("\r")) return text;
    if (
      inMermaid &&
      !state.selection.ranges.every((range) =>
        inMermaid(state, range.from, range.to),
      )
    ) {
      return text;
    }
    return normalizeMermaidClipboardText(text);
  });

  // Obsidian intercepts rich Markdown paste when the clipboard offers
  // text/markdown, HTML or links, replacing the selection before CodeMirror
  // runs its input filters. Inside Mermaid, paste the plain-text representation
  // instead so the surrounding Markdown syntax is never executed or nested.
  // Upstream CodeMirror lacks this facet, so keep the filter as a fallback.
  const pasteHook = (
    EditorView as unknown as ClipboardAwareEditorView
  ).clipboardPasteHook;
  if (!pasteHook || !inMermaid) return filter;

  return [
    filter,
    Prec.highest(
      pasteHook.of((view, data, plainText) => {
        const { state } = view;
        if (
          state.readOnly ||
          typeof plainText !== "string" ||
          !plainText ||
          data.files.length > 0 ||
          !Array.from(data.types).some((type) => type !== "text/plain") ||
          !state.selection.ranges.every((range) =>
            inMermaid(state, range.from, range.to),
          )
        ) {
          return false;
        }

        view.dispatch(
          state.replaceSelection(normalizeMermaidClipboardText(plainText)),
          {
            userEvent: "input.paste",
            scrollIntoView: true,
          },
        );
        return true;
      }),
    ),
  ];
}

/** Markdown note scope: every selection must be inside Mermaid fence content. */
export function mdMermaidClipboardNormalization(): Extension {
  return mermaidClipboardNormalization(isMermaidPasteTarget);
}
