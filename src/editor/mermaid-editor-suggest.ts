import {
  Editor,
  EditorPosition,
  EditorSuggest,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
  TFile,
} from "obsidian";
import { DIAGRAM_TEMPLATES } from "../templates";
import { extractSymbols, MermaidSymbol } from "../analysis/symbols";
import {
  canonicalQuotePrefix,
  FenceLines,
  scanMermaidFences,
  stripQuotePrefix,
} from "./mermaid-fence";
import { KEYWORDS } from "./mermaid-completion";
import {
  findFrontmatterBlock,
  FRONTMATTER_SNIPPET,
  FrontmatterCompletion,
  getFrontmatterCompletion,
  keyOptionsFor,
  valueOptionsFor,
} from "../analysis/frontmatter";
import {
  configKeyLabel,
  configValueLabel,
  symbolKindLabel,
  t,
  templateLabel,
} from "../i18n";
import type MermaidScribePlugin from "../main";

export interface MermaidSuggestion {
  label: string;
  name?: string;
  detail?: string;
  apply?: string;
  matchText: string;
  priority: number;
  order: number;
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

    // Frontmatter config block (scoped to this fence): complete keys and
    // values; inside quoted or otherwise non-word values, suppress all
    // completion.
    const fmState = this.fenceFrontmatter(
      editor,
      file,
      cursor.line,
      cursor.ch,
    );
    if (fmState.inBlock) {
      if (!fmState.completion) return null;

      const wordMatch = /[\w-]*$/.exec(before);
      const fromCh = cursor.ch - (wordMatch?.[0].length ?? 0);
      return {
        start: { line: cursor.line, ch: fromCh },
        end: cursor,
        query: wordMatch?.[0] ?? "",
      };
    }

    // `---` on the first content line suggests the full config block.
    const dashMatch = /^-{1,3}$/.exec(before);
    if (dashMatch && this.isFirstContentLine(editor, cursor.line)) {
      return {
        start: { line: cursor.line, ch: cursor.ch - dashMatch[0].length },
        end: cursor,
        query: dashMatch[0],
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
    const fmState = this.fenceFrontmatter(
      context.editor,
      context.file,
      context.start.line,
      context.start.ch + context.query.length,
    );
    if (fmState.inBlock) {
      const frontmatter = fmState.completion;
      if (!frontmatter) return [];

      const partial = context.query.toLowerCase();
      if (frontmatter.kind === "values") {
        return valueOptionsFor(frontmatter.key)
          .filter((value) => !partial || value.toLowerCase().startsWith(partial))
          .map((value) => ({
            label: value,
            name: configValueLabel(value),
            detail: t("completion.frontmatterValue"),
            matchText: value.toLowerCase(),
            priority: 10,
            order: 0,
          }));
      }
      return keyOptionsFor(frontmatter.parentKey)
        .filter((key) => !partial || key.toLowerCase().startsWith(partial))
        .map((key, index) => ({
          label: `${key}:`,
          name: configKeyLabel(key),
          detail: t("completion.frontmatterKey"),
          matchText: key.toLowerCase(),
          priority: 10,
          order: index,
        }));
    }

    if (
      /^-{1,3}$/.test(context.query) &&
      this.isFirstContentLine(context.editor, context.start.line)
    ) {
      return [
        {
          label: "---",
          detail: t("completion.frontmatterSnippet"),
          apply: FRONTMATTER_SNIPPET,
          matchText: "---",
          priority: 0,
          order: 0,
        },
      ];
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
          name: label,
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
        name: symbol.label,
        detail: t("completion.symbolDetail", {
          kind: symbolKindLabel(symbol.kind),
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
    const row = el.createDiv({ cls: "mermaid-scribe-suggest-row" });
    row.createSpan({ cls: "mermaid-scribe-suggest-label", text: value.label });
    if (value.name) {
      row.createSpan({ cls: "mermaid-scribe-suggest-name", text: value.name });
    }
    if (value.detail) {
      el.createDiv({ cls: "mermaid-scribe-suggest-type", text: value.detail });
    }
  }

  override selectSuggestion(
    value: MermaidSuggestion,
    _evt: MouseEvent | KeyboardEvent,
  ): void {
    const context = this.context;
    if (!context) return;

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

  /**
   * Resolves the frontmatter block inside the mermaid fence that contains
   * the cursor. In notes the document is the whole note, so the `---` block
   * only exists relative to the fence content.
   */
  private fenceFrontmatter(
    editor: Editor,
    file: TFile | null,
    line: number,
    ch: number,
  ): { inBlock: boolean; completion: FrontmatterCompletion | null } {
    const fences = this.getFences(editor, file);
    const fence = fences.find(
      (item) => line >= item.contentStartLine && line <= item.contentEndLine,
    );
    if (!fence) return { inBlock: false, completion: null };

    const count = fence.contentEndLine - fence.contentStartLine + 1;
    const localLine = line - fence.contentStartLine;
    const { prefix } = stripQuotePrefix(
      editor.getLine(line),
      fence.quoteDepth,
    );
    const localCh = Math.max(0, ch - prefix.length);

    const getLocalLine = (index: number) =>
      stripQuotePrefix(
        editor.getLine(fence.contentStartLine + index),
        fence.quoteDepth,
      ).rest;

    const block = findFrontmatterBlock(getLocalLine, count - 1);
    const inBlock =
      !!block &&
      localLine > block.start &&
      (block.end === null || localLine < block.end);
    if (!inBlock) return { inBlock: false, completion: null };

    return {
      inBlock: true,
      completion: getFrontmatterCompletion(
        getLocalLine,
        count - 1,
        localLine,
        localCh,
      ),
    };
  }

  private isFirstContentLine(editor: Editor, line: number): boolean {
    for (let i = 0; i < line; i++) {
      if (editor.getLine(i).trim() !== "") return false;
    }
    return true;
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
