import { Extension } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";
import {
  getCachedMermaidFences,
  stripQuotePrefix,
} from "./mermaid-fence";
import { mermaidFenceLinter } from "./mermaid-diagnostics";
import { specialTextMatches } from "./nontext-highlight";
import { findFrontmatterBlock } from "../analysis/frontmatter";
import { findDiagramHeader } from "../analysis/diagram-type";
import {
  stateDiagramTokenClass,
  tokenizeStateDiagramLine,
} from "./state-diagram-highlight";
import type { MermaidScribeSettings } from "../settings";

const TOKEN_RE =
  /(%%.*$)|("(?:[^"\\]|\\.)*")|(-->>|---|-.->|==>|-->|--x|--o|<--|->>|->|\|\|--o\{|\|\|--\|\{|--\||\.\.>)|(\b(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|gantt|pie|mindmap|timeline|gitGraph|journey|quadrantChart|xychart-beta|block-beta|architecture-beta|radar-beta|sankey-beta|treemap-beta|subgraph|end|participant|actor|loop|alt|else|opt|par|and|rect|note|classDef|class|style|linkStyle|click|direction|title|section|dateFormat|axisFormat|autonumber|activate|deactivate)\b)/g;

function buildDecorations(view: EditorView): DecorationSet {
  const doc = view.state.doc;
  const fences = getCachedMermaidFences(doc);
  const ranges: Array<{ from: number; to: number; deco: Decoration }> = [];

  for (const fence of fences) {
    if (fence.contentStartLine > fence.contentEndLine) continue;

    const contentFirstLine = fence.contentStartLine + 1; // 1-based
    const contentLastLine = fence.contentEndLine + 1;
    const contentCount = contentLastLine - contentFirstLine + 1;
    const isStateDiagram =
      findDiagramHeader(
        (index) =>
          stripQuotePrefix(
            doc.line(contentFirstLine + index).text,
            fence.quoteDepth,
          ).rest,
        contentCount - 1,
      )?.type === "state";

    const frontmatter = findFrontmatterBlock(
      (index) =>
        stripQuotePrefix(
          doc.line(contentFirstLine + index).text,
          fence.quoteDepth,
        ).rest,
      contentCount - 1,
    );
    const frontmatterEnd =
      frontmatter?.end ?? (frontmatter ? contentCount - 1 : -1);

    let lastLine = 0;

    for (const visible of view.visibleRanges) {
      const firstVisible = doc.lineAt(visible.from).number;
      const lastVisible = doc.lineAt(visible.to).number;
      const fromLine = Math.max(contentFirstLine, firstVisible);
      const toLine = Math.min(contentLastLine, lastVisible);

      for (let lineNo = fromLine; lineNo <= toLine; lineNo++) {
        if (lineNo <= lastLine) continue;
        lastLine = lineNo;

        const rawLine = doc.line(lineNo);
        const { prefix, rest } = stripQuotePrefix(rawLine.text, fence.quoteDepth);
        const base = rawLine.from + prefix.length;

        const localLine = lineNo - contentFirstLine;
        const inFrontmatterLine =
          !!frontmatter &&
          localLine >= frontmatter.start &&
          localLine <= frontmatterEnd;
        if (inFrontmatterLine) {
          if (
            localLine === frontmatter.start ||
            localLine === frontmatter.end
          ) {
            ranges.push({
              from: base,
              to: base + rest.length,
              deco: Decoration.mark({ class: "mm-frontmatter-marker" }),
            });
            continue;
          }
          const keyMatch = /^(\s*)([\w-]+)(\s*:)/.exec(rest);
          if (keyMatch) {
            const start = base + keyMatch[1].length;
            ranges.push({
              from: start,
              to: start + keyMatch[2].length,
              deco: Decoration.mark({ class: "mm-frontmatter-key" }),
            });
            continue;
          }
        }

        if (isStateDiagram) {
          for (const token of tokenizeStateDiagramLine(rest)) {
            ranges.push({
              from: base + token.index,
              to: base + token.index + token.length,
              deco: Decoration.mark({
                class: stateDiagramTokenClass(token.kind),
              }),
            });
          }
        } else {
          for (const match of rest.matchAll(TOKEN_RE)) {
            if (match.index === undefined) continue;

            const from = base + match.index;
            const to = from + match[0].length;

            let className = "";
            if (match[1]) className = "mm-comment";
            else if (match[2]) className = "mm-string";
            else if (match[3]) className = "mm-arrow";
            else if (match[4]) className = "mm-keyword";

            if (className) {
              ranges.push({
                from,
                to,
                deco: Decoration.mark({ class: className }),
              });
            }
          }
        }

        // Non-text tokens inside label text (`\n`, `<b>…</b>`, `<br/>` …).
        if (!inFrontmatterLine && !rest.trimStart().startsWith("%%")) {
          const commentAt = rest.indexOf("%%");
          for (const special of specialTextMatches(rest)) {
            if (commentAt >= 0 && special.index >= commentAt) continue;
            ranges.push({
              from: base + special.index,
              to: base + special.index + special.length,
              deco: Decoration.mark({ class: "mm-nontext" }),
            });
          }
        }
      }
    }
  }

  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  return Decoration.set(
    ranges.map((range) => range.deco.range(range.from, range.to)),
    true,
  );
}

/**
 * Editor extension for Markdown notes:
 * - lightweight, fenced-block-only syntax highlighting (visible ranges only)
 * - Mermaid parse diagnostics mapped back to fence lines
 *
 * Completion inside fences is handled by MermaidEditorSuggest (the EditorSuggest
 * API), because Obsidian's Markdown editor does not consume CodeMirror
 * `languageData` autocomplete sources.
 */
export function mdMermaidSupport(
  getSettings: () => MermaidScribeSettings,
): Extension {
  const highlighter = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = getSettings().mdHighlightingEnabled
          ? buildDecorations(view)
          : Decoration.none;
      }

      update(update: ViewUpdate) {
        if (!getSettings().mdHighlightingEnabled) {
          this.decorations = Decoration.none;
          return;
        }
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildDecorations(update.view);
        }
      }
    },
    {
      decorations: (value) => value.decorations,
    },
  );

  return [
    highlighter,
    mermaidFenceLinter(() => getSettings().diagramThemeSource),
  ];
}
