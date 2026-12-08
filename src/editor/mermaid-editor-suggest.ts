import {
  Editor,
  EditorPosition,
  EditorSuggest,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
  TFile,
} from "obsidian";
import { DIAGRAM_TEMPLATES } from "../templates";
import { t, templateLabel } from "../i18n";
import { extractSymbols, MermaidSymbol } from "../analysis/symbols";
import {
  canonicalQuotePrefix,
  FenceLines,
  scanMermaidFences,
  stripQuotePrefix,
} from "./mermaid-fence";
import { KEYWORDS } from "./mermaid-completion";
import {
  ColorFormat,
  formatColorComponents,
  PRESET_COLORS,
} from "../colors";
import { ColorPickerModal } from "../modals/color-picker-modal";
import type MermaidScribePlugin from "../main";

export interface MermaidSuggestion {
  label: string;
  display: string;
  detail?: string;
  apply?: string;
  matchText: string;
  priority: number;
  order: number;
  kind?: "color" | "color-picker";
  color?: string;
}

const TRIGGER_WORD_RE = /([A-Za-z_][\w-]*)$/;
const FENCE_CACHE_TTL_MS = 1000;

const KIND_PRIORITY: Record<string, number> = {
  node: 10,
  participant: 10,
  class: 10,
  entity: 10,
  state: 10,
  subgraph: 12,
};

/**
 * Suggestion popup inside ```mermaid fences in Markdown notes.
 * Obsidian does not consume CodeMirror `languageData` autocomplete sources,
 * so completion is implemented through the public EditorSuggest API, which
 * works in both Live Preview and Source mode.
 */
export class MermaidEditorSuggest extends EditorSuggest<MermaidSuggestion> {
  private fenceCache: {
    path: string;
    lineCount: number;
    stamp: number;
    fences: FenceLines[];
  } | null = null;

  constructor(private readonly plugin: MermaidScribePlugin) {
    super(plugin.app);
    this.limit = 50;
  }

  override onTrigger(
    cursor: EditorPosition,
    editor: Editor,
    file: TFile | null,
  ): EditorSuggestTriggerInfo | null {
    if (!this.plugin.settings.mdCompletionEnabled) return null;
    if (!file) return null;

    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    if (before.trimStart().startsWith("%%")) return null;
    if (!this.findEnclosingFence(editor, file, cursor.line)) return null;

    // Right after `rgb(` / `rgba(`: offer draw.io swatches whose components
    // are inserted in place (sequence diagram `rect rgb(...)`).
    if (/(?:^|[^\w])rgba?\(\s*$/i.test(before)) {
      return {
        start: { line: cursor.line, ch: cursor.ch },
        end: cursor,
        query: "",
      };
    }

    // Skip label/string areas where word completion is noise.
    // Note: `{` is intentionally not checked because ER crow's-foot notation
    // (e.g. `||--o{`) contains an unmatched brace.
    const opens = (before.match(/[\[(]/g) ?? []).length;
    const closes = (before.match(/[\])]/g) ?? []).length;
    if (opens > closes) return null;
    if ((before.match(/\|/g) ?? []).length % 2 === 1) return null;
    if ((before.match(/"/g) ?? []).length % 2 === 1) return null;

    const match = TRIGGER_WORD_RE.exec(before);
    if (!match) return null;

    const word = match[1];
    return {
      start: { line: cursor.line, ch: cursor.ch - word.length },
      end: cursor,
      query: word,
    };
  }

  override getSuggestions(context: EditorSuggestContext): MermaidSuggestion[] {
    if (context.query === "") {
      const lineText = context.editor.getLine(context.start.line);
      const before = lineText.slice(0, context.start.ch);
      const rgbMatch = /(?:^|[^\w])(rgba?)\(\s*$/i.exec(before);
      if (rgbMatch) {
        return this.getRgbSuggestions(
          /^rgba$/i.test(rgbMatch[1]) ? "rgba" : "rgb",
        );
      }
      return [];
    }

    const query = context.query.toLowerCase();
    const lineText = context.editor.getLine(context.start.line);
    const before = lineText
      .slice(0, context.start.ch)
      .replace(/^(?:[ \t]*>[ \t]?)*/, "");
    const atLineStart = before.trim() === "";

    const candidates: MermaidSuggestion[] = [];

    if (atLineStart) {
      DIAGRAM_TEMPLATES.forEach((template, index) => {
        const label = templateLabel(template);
        candidates.push({
          label: template.header,
          display: `${label} (${template.header})`,
          detail: t("completion.templateDetail"),
          apply: `${template.header}\n${template.body}`,
          matchText: `${label} ${template.label} ${template.header}`.toLowerCase(),
          priority: 30,
          order: index,
        });
      });
    }

    const symbols = this.getFenceSymbols(
      context.editor,
      context.file,
      context.start.line,
    );
    const keywordNames = new Set(KEYWORDS);
    const seen = new Set<string>();

    symbols.forEach((symbol, index) => {
      if (seen.has(symbol.name) || keywordNames.has(symbol.name)) return;
      seen.add(symbol.name);
      candidates.push({
        label: symbol.name,
        display: symbol.name,
        detail: t("completion.symbolDetail", {
          kind: symbol.kind,
          line: symbol.line,
        }),
        matchText: symbol.name.toLowerCase(),
        priority: KIND_PRIORITY[symbol.kind] ?? 20,
        order: index,
      });
    });

    KEYWORDS.forEach((keyword, index) => {
      candidates.push({
        label: keyword,
        display: keyword,
        detail: t("completion.keywordDetail"),
        matchText: keyword.toLowerCase(),
        priority: 50,
        order: index,
      });
    });

    return candidates
      .map((candidate) => ({
        candidate,
        score:
          candidate.label.toLowerCase().startsWith(query) ||
          candidate.matchText.startsWith(query)
            ? 0
            : 1,
      }))
      .filter(
        ({ candidate, score }) =>
          score === 0 || candidate.matchText.includes(query),
      )
      .sort(
        (a, b) =>
          a.score - b.score ||
          a.candidate.priority - b.candidate.priority ||
          a.candidate.order - b.candidate.order,
      )
      .map(({ candidate }) => candidate)
      .slice(0, this.limit);
  }

  override renderSuggestion(value: MermaidSuggestion, el: HTMLElement): void {
    el.addClass("mermaid-scribe-suggest");

    if (value.kind === "color" && value.color) {
      const row = el.createDiv({ cls: "mermaid-scribe-suggest-color" });
      const dot = row.createEl("span", { cls: "mermaid-scribe-color-dot" });
      dot.style.backgroundColor = value.color;
      row.createEl("span", { text: value.display });
      return;
    }

    el.createDiv({ cls: "mermaid-scribe-suggest-title", text: value.display });
    if (value.detail) {
      el.createDiv({ cls: "mermaid-scribe-suggest-detail", text: value.detail });
    }
  }

  override selectSuggestion(
    value: MermaidSuggestion,
    _evt: MouseEvent | KeyboardEvent,
  ): void {
    const context = this.context;
    if (!context) return;

    if (value.kind === "color" || value.kind === "color-picker") {
      const insertWithParen = (components: string) => {
        const endLineText = context.editor.getLine(context.end.line);
        const nextChar = endLineText.charAt(context.end.ch);
        const insert = nextChar === ")" ? components : `${components})`;
        context.editor.replaceRange(insert, context.start, context.end);
        if (nextChar === ")") {
          context.editor.setCursor({
            line: context.end.line,
            ch: context.end.ch + 1,
          });
        }
      };

      if (value.kind === "color") {
        insertWithParen(value.apply ?? value.display);
        return;
      }

      const lineText = context.editor.getLine(context.start.line);
      const before = lineText.slice(0, context.start.ch);
      const rgbMatch = /(?:^|[^\w])(rgba?)\(\s*$/i.exec(before);
      const format: ColorFormat =
        rgbMatch && /^rgba$/i.test(rgbMatch[1]) ? "rgba" : "rgb";

      new ColorPickerModal(this.plugin.app, "", (hex, alpha) => {
        insertWithParen(formatColorComponents(hex, format, alpha ?? 1));
      }).open();
      return;
    }

    let insert = value.apply ?? value.label;

    if (insert.includes("\n")) {
      const fence = this.findEnclosingFence(
        context.editor,
        context.file,
        context.start.line,
      );
      const depth = fence?.quoteDepth ?? 0;
      if (depth > 0) {
        const prefix = canonicalQuotePrefix(depth);
        insert = insert
          .split("\n")
          .map((line) =>
            line.length > 0 ? `${prefix}${line}` : prefix.trimEnd(),
          )
          .join("\n");
      }
    }

    context.editor.replaceRange(insert, context.start, context.end);
  }

  private getRgbSuggestions(format: ColorFormat): MermaidSuggestion[] {
    const options = PRESET_COLORS.map(
      (hex, index): MermaidSuggestion => ({
        label: hex,
        display: formatColorComponents(hex, format),
        detail: t("completion.colorDetail"),
        apply: formatColorComponents(hex, format),
        kind: "color",
        color: hex,
        matchText: hex,
        priority: 10,
        order: index,
      }),
    );

    options.push({
      label: t("color.pickFromHash"),
      display: t("color.moreColors"),
      detail: t("completion.colorDetail"),
      kind: "color-picker",
      matchText: "",
      priority: 50,
      order: 999,
    });

    return options.slice(0, this.limit);
  }

  private getFences(editor: Editor, file: TFile | null): FenceLines[] {
    const path = file?.path ?? "";
    const lineCount = editor.lineCount();
    const now = Date.now();
    const cached = this.fenceCache;

    if (
      cached &&
      cached.path === path &&
      cached.lineCount === lineCount &&
      now - cached.stamp < FENCE_CACHE_TTL_MS
    ) {
      return cached.fences;
    }

    const lines: string[] = [];
    for (let i = 0; i < lineCount; i++) {
      lines.push(editor.getLine(i));
    }

    const fences = scanMermaidFences(lines);
    this.fenceCache = { path, lineCount, stamp: now, fences };
    return fences;
  }

  private findEnclosingFence(
    editor: Editor,
    file: TFile | null,
    line: number,
  ): FenceLines | null {
    return (
      this.getFences(editor, file).find(
        (fence) =>
          line >= fence.contentStartLine && line <= fence.contentEndLine,
      ) ?? null
    );
  }

  private getFenceSymbols(
    editor: Editor,
    file: TFile | null,
    line: number,
  ): MermaidSymbol[] {
    const fence = this.findEnclosingFence(editor, file, line);
    if (!fence) return [];

    const lines: string[] = [];
    for (let i = fence.contentStartLine; i <= fence.contentEndLine; i++) {
      lines.push(stripQuotePrefix(editor.getLine(i), fence.quoteDepth).rest);
    }
    return extractSymbols(lines.join("\n"));
  }
}
