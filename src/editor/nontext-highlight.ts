import { Extension, Range } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";
import { findFrontmatterBlock } from "../analysis/frontmatter";

export interface SpecialTextMatch {
  index: number;
  length: number;
}

/**
 * Non-text tokens embedded in Mermaid label text: escape sequences such as
 * `\n` and HTML-style formatting wrappers such as `<b>…</b>` or `<br/>`.
 * They get their own highlight color so they stand apart from the text.
 */
const SPECIAL_TEXT_RE =
  /\\(?:n|r|t|\\|"|')|<\/?(?:b|i|u|s|em|strong|small|sub|sup|br|span|font|p|div|code|mark|a)(?:\s[^<>{}]*?)?\/?>/gi;

export function specialTextMatches(text: string): SpecialTextMatch[] {
  const matches: SpecialTextMatch[] = [];
  SPECIAL_TEXT_RE.lastIndex = 0;
  let match = SPECIAL_TEXT_RE.exec(text);
  while (match) {
    matches.push({ index: match.index, length: match[0].length });
    match = SPECIAL_TEXT_RE.exec(text);
  }
  return matches;
}

function buildSpecials(view: EditorView): DecorationSet {
  const doc = view.state.doc;
  const block = findFrontmatterBlock(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );
  const frontmatterStart = block?.start ?? -1;
  const frontmatterEnd = block ? (block.end ?? doc.lines - 1) : -1;

  const ranges: Array<Range<Decoration>> = [];
  const seen = new Set<number>();

  for (const visible of view.visibleRanges) {
    const first = doc.lineAt(visible.from).number;
    const last = doc.lineAt(visible.to).number;
    for (let lineNo = first; lineNo <= last; lineNo++) {
      if (seen.has(lineNo)) continue;
      seen.add(lineNo);

      const lineIndex = lineNo - 1;
      if (
        block &&
        lineIndex >= frontmatterStart &&
        lineIndex <= frontmatterEnd
      ) {
        continue;
      }
      const line = doc.line(lineNo);
      if (line.text.trimStart().startsWith("%%")) continue;

      for (const match of specialTextMatches(line.text)) {
        ranges.push(
          Decoration.mark({ class: "mm-nontext" }).range(
            line.from + match.index,
            line.from + match.index + match.length,
          ),
        );
      }
    }
  }

  return Decoration.set(ranges, true);
}

/** `.mmd` editor extension: highlights non-text tokens in diagram labels. */
export function nonTextHighlight(): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildSpecials(view);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildSpecials(update.view);
        }
      }
    },
    {
      decorations: (value) => value.decorations,
    },
  );
}
