import { EditorState, Extension } from "@codemirror/state";
import { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
} from "@codemirror/view";
import {
  findMermaidFenceAt,
  getCachedMermaidFences,
  isInMermaidContent,
  stripQuotePrefix,
} from "./mermaid-fence";
import { completeMermaid } from "./mermaid-completion";
import { extractSymbols } from "../analysis/symbols";
import { mermaidFenceLinter } from "./mermaid-diagnostics";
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
            ranges.push({ from, to, deco: Decoration.mark({ class: className }) });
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

function fenceCompletionSource(
  context: CompletionContext,
): CompletionResult | null {
  const fence = findMermaidFenceAt(context.state.doc, context.pos);
  if (!fence || fence.contentStartLine > fence.contentEndLine) {
    return completeMermaid(context);
  }

  const lines: string[] = [];
  for (
    let lineNo = fence.contentStartLine + 1;
    lineNo <= fence.contentEndLine + 1;
    lineNo++
  ) {
    lines.push(stripQuotePrefix(context.state.doc.line(lineNo).text, fence.quoteDepth).rest);
  }

  return completeMermaid(context, extractSymbols(lines.join("\n")));
}

/**
 * Editor extension for Markdown notes:
 * - lightweight, fenced-block-only syntax highlighting (visible ranges only)
 * - scoped completion source (keywords, arrows, templates and document symbols)
 * - Mermaid parse diagnostics mapped back to fence lines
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
    mermaidFenceLinter(),
    EditorState.languageData.of((state, pos) => {
      if (!getSettings().mdCompletionEnabled) return [];
      return isInMermaidContent(state, pos)
        ? [{ autocomplete: fenceCompletionSource }]
        : [];
    }),
  ];
}
