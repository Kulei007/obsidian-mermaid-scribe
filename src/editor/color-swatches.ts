import type { App } from "obsidian";
import { Extension, Range } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from "@codemirror/view";
import { ColorFormat, normalizeHex } from "../colors";
import { findFrontmatterBlock } from "../analysis/frontmatter";
import { t } from "../i18n";
import { openColorMenu } from "./color-menu";
import { getCachedMermaidFences, stripQuotePrefix } from "./mermaid-fence";

export interface ColorLiteral {
  index: number;
  length: number;
  text: string;
  hex: string;
  alpha: number;
  format: ColorFormat;
  /** CSS background used by the inline swatch. */
  fill: string;
}

const COLOR_RE =
  /(?<![0-9A-Za-z_])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-fA-F])|\brgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([01](?:\.\d+)?|\.\d+)\s*)?\)/gi;

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Finds hex and rgb()/rgba() color literals in one line of mermaid code. */
export function findColorLiterals(text: string): ColorLiteral[] {
  const results: ColorLiteral[] = [];
  COLOR_RE.lastIndex = 0;
  let match = COLOR_RE.exec(text);
  while (match) {
    const raw = match[0];
    if (raw.startsWith("#")) {
      const hex = normalizeHex(raw);
      if (hex) {
        results.push({
          index: match.index,
          length: raw.length,
          text: raw,
          hex,
          alpha: 1,
          format: "hex",
          fill: hex,
        });
      }
    } else {
      const r = Number(match[1]);
      const g = Number(match[2]);
      const b = Number(match[3]);
      const alpha = match[4] === undefined ? 1 : Number(match[4]);
      if (
        r <= 255 &&
        g <= 255 &&
        b <= 255 &&
        Number.isFinite(alpha) &&
        alpha >= 0 &&
        alpha <= 1
      ) {
        const format: ColorFormat = /^rgba/i.test(raw) ? "rgba" : "rgb";
        const hex = rgbToHex(r, g, b);
        results.push({
          index: match.index,
          length: raw.length,
          text: raw,
          hex,
          alpha,
          format,
          fill: alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : hex,
        });
      }
    }
    match = COLOR_RE.exec(text);
  }
  return results;
}

class ColorSwatchWidget extends WidgetType {
  constructor(
    private readonly literal: ColorLiteral,
    private readonly pos: number,
    private readonly app: App,
    private readonly quoteUnquotedYaml: boolean,
  ) {
    super();
  }

  override eq(other: WidgetType): boolean {
    if (!(other instanceof ColorSwatchWidget)) return false;
    return (
      other.pos === this.pos &&
      other.app === this.app &&
      other.quoteUnquotedYaml === this.quoteUnquotedYaml &&
      other.literal.text === this.literal.text &&
      other.literal.hex === this.literal.hex &&
      other.literal.alpha === this.literal.alpha &&
      other.literal.format === this.literal.format
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const { literal } = this;
    const swatch = createSpan({ cls: "mermaid-scribe-inline-swatch" });
    swatch.style.backgroundColor = literal.fill;
    const label = t("color.editSwatch");
    swatch.setAttribute("role", "button");
    swatch.setAttribute("aria-label", label);
    swatch.setAttribute("title", label);

    swatch.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    swatch.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const from = this.pos;
      const initialColor =
        literal.format === "hex" ? literal.hex.toUpperCase() : literal.text;
      view.focus();
      openColorMenu({
        app: this.app,
        view,
        pos: from,
        format: literal.format,
        mode: "full",
        replaceRange: { from, to: from + literal.length },
        initialColor,
        currentAlpha: literal.alpha,
        quote: this.quoteUnquotedYaml,
      });
    });
    return swatch;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function addLineDecorations(
  ranges: Array<Range<Decoration>>,
  text: string,
  base: number,
  app: App,
  inFrontmatter: boolean,
): void {
  const commentAt = text.indexOf("%%");
  const scanText = commentAt >= 0 ? text.slice(0, commentAt) : text;
  for (const literal of findColorLiterals(scanText)) {
    const pos = base + literal.index;
    const unquotedYamlValue =
      inFrontmatter &&
      literal.format === "hex" &&
      /^\s*[\w-]+\s*:\s*$/.test(scanText.slice(0, literal.index));
    ranges.push(
      Decoration.widget({
        widget: new ColorSwatchWidget(literal, pos, app, unquotedYamlValue),
        side: -1,
      }).range(pos),
    );
  }
}

function buildFenceDecorations(view: EditorView, app: App): DecorationSet {
  const doc = view.state.doc;
  const ranges: Array<Range<Decoration>> = [];
  const seen = new Set<number>();

  for (const fence of getCachedMermaidFences(doc)) {
    if (fence.contentStartLine > fence.contentEndLine) continue;
    const firstContent = fence.contentStartLine + 1;
    const lastContent = fence.contentEndLine + 1;
    const count = lastContent - firstContent + 1;
    const localLines: string[] = [];
    for (let i = 0; i < count; i++) {
      localLines.push(
        stripQuotePrefix(
          doc.line(firstContent + i).text,
          fence.quoteDepth,
        ).rest,
      );
    }
    const block = findFrontmatterBlock(
      (index) => localLines[index] ?? "",
      count - 1,
    );

    for (const visible of view.visibleRanges) {
      const firstVisible = doc.lineAt(visible.from).number;
      const lastVisible = doc.lineAt(visible.to).number;
      const fromLine = Math.max(firstContent, firstVisible);
      const toLine = Math.min(lastContent, lastVisible);

      for (let lineNo = fromLine; lineNo <= toLine; lineNo++) {
        if (seen.has(lineNo)) continue;
        seen.add(lineNo);
        const line = doc.line(lineNo);
        const local = lineNo - firstContent;
        const inFrontmatter =
          !!block &&
          local > block.start &&
          (block.end === null || local < block.end);
        const { prefix, rest } = stripQuotePrefix(
          line.text,
          fence.quoteDepth,
        );
        addLineDecorations(
          ranges,
          rest,
          line.from + prefix.length,
          app,
          inFrontmatter,
        );
      }
    }
  }

  return Decoration.set(ranges, true);
}

function buildDocumentDecorations(view: EditorView, app: App): DecorationSet {
  const doc = view.state.doc;
  const ranges: Array<Range<Decoration>> = [];
  const seen = new Set<number>();
  const block = findFrontmatterBlock(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );

  for (const visible of view.visibleRanges) {
    const first = doc.lineAt(visible.from).number;
    const last = doc.lineAt(visible.to).number;
    for (let lineNo = first; lineNo <= last; lineNo++) {
      if (seen.has(lineNo)) continue;
      seen.add(lineNo);
      const line = doc.line(lineNo);
      const lineIndex = lineNo - 1;
      const inFrontmatter =
        !!block &&
        lineIndex > block.start &&
        (block.end === null || lineIndex < block.end);
      addLineDecorations(ranges, line.text, line.from, app, inFrontmatter);
    }
  }

  return Decoration.set(ranges, true);
}

function swatchPlugin(
  build: (view: EditorView) => DecorationSet,
): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = build(view);
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = build(update.view);
        }
      }
    },
    {
      decorations: (value) => value.decorations,
    },
  );
}

/** Inline color swatches inside ```mermaid fences of Markdown notes. */
export function mdColorSwatches(app: App): Extension {
  return swatchPlugin((view) => buildFenceDecorations(view, app));
}

/** Inline color swatches for the whole `.mmd` document. */
export function mmdColorSwatches(app: App): Extension {
  return swatchPlugin((view) => buildDocumentDecorations(view, app));
}
