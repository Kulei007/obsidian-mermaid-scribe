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
  DiagramType,
  diagramTypeForCompletion,
  isArrowApplicable,
  isKeywordApplicable,
  isTemplateApplicable,
} from "../analysis/diagram-type";
import {
  canonicalQuotePrefix,
  FenceLines,
  scanMermaidFences,
  stripQuotePrefix,
} from "./mermaid-fence";
import {
  ARROWS,
  KEYWORDS,
  notePositionItems,
  openStyleSymbolMenu,
} from "./mermaid-completion";
import {
  isFilterSessionActive,
  isInsertGuardActive,
  openFrontmatterMenu,
} from "./frontmatter-menu";
import {
  getLastFocusedView,
  KEYWORD_SNIPPETS,
  parseSnippetTemplate,
  setActiveSnippet,
  snippetPositions,
  withLineAffinity,
} from "./snippets";
import { openColorMenu } from "./color-menu";
import {
  findFrontmatterBlock,
  FRONTMATTER_SNIPPET,
} from "../analysis/frontmatter";
import {
  arrowDetail,
  keywordDetail,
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
  /** VSCode-style snippet template with `${n:text}` placeholders. */
  snippet?: string;
  matchText: string;
  priority: number;
  order: number;
}

const TRIGGER_WORD_RE = /([A-Za-z_][\w-]*)$/;
const ARROW_TRIGGER_RE = /([-.=>|<][-.=>|<ox{}]*)$/;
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
    // Suppress the popup right after a floating-menu selection completed a word.
    if (isInsertGuardActive()) return null;
    // A filterable floating menu owns completion while it is open/filtering;
    // avoid a second stacked suggestion popup.
    if (isFilterSessionActive()) return null;

    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    if (before.trimStart().startsWith("%%")) return null;
    if (!this.findEnclosingFence(editor, file, cursor.line)) return null;

    // Inside the frontmatter block the plugin's own floating menu handles all
    // completion (keys/values); never open a second suggestion popup here.
    if (this.isInFenceFrontmatter(editor, file, cursor.line)) return null;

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
    const opens = (before.match(/[[(]/g) ?? []).length;
    const closes = (before.match(/[\])]/g) ?? []).length;
    if (opens > closes) return null;
    if ((before.match(/\|/g) ?? []).length % 2 === 1) return null;
    if ((before.match(/"/g) ?? []).length % 2 === 1) return null;

    const word = TRIGGER_WORD_RE.exec(before);
    const match = word ?? ARROW_TRIGGER_RE.exec(before);
    if (!match) return null;

    const query = match[1];
    return {
      start: { line: cursor.line, ch: cursor.ch - query.length },
      end: cursor,
      query,
    };
  }

  override getSuggestions(context: EditorSuggestContext): MermaidSuggestion[] {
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
    const diagramType = this.getFenceDiagramType(
      context.editor,
      context.file,
      context.start.line,
    );

    if (atLineStart) {
      DIAGRAM_TEMPLATES.forEach((template, index) => {
        if (!isTemplateApplicable(template.header, diagramType)) return;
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
      if (!isKeywordApplicable(keyword, diagramType)) return;
      candidates.push({
        label: keyword,
        detail: keywordDetail(keyword),
        snippet: KEYWORD_SNIPPETS[keyword],
        matchText: keyword.toLowerCase(),
        priority: 50,
        order: index,
      });
    });

    ARROWS.forEach((arrow, index) => {
      if (!isArrowApplicable(arrow, diagramType)) return;
      candidates.push({
        label: arrow,
        detail: arrowDetail(arrow, diagramType),
        matchText: arrow,
        priority: 40,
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

    // Chained keyword flows (the Markdown side drives them through the
    // editor API + the plugin's floating menus):
    //   rect → `rect rgba(` and the color components menu
    //   note → `note ` and the placement menu (over / right of / left of)
    if (value.label === "rect") {
      const text = "rect rgba(";
      context.editor.replaceRange(text, context.start, context.end);
      const caret = {
        line: context.start.line,
        ch: context.start.ch + text.length,
      };
      context.editor.setSelection(caret, caret);
      const view = getLastFocusedView();
      if (view) {
        const line = view.state.doc.line(
          Math.min(caret.line + 1, view.state.doc.lines),
        );
        openColorMenu({
          app: this.plugin.app,
          view,
          pos: line.from + caret.ch,
          format: "rgba",
          mode: "components",
        });
      }
      return;
    }

    if (value.label === "note") {
      const diagramType = this.getFenceDiagramType(
        context.editor,
        context.file,
        context.start.line,
      );
      const text = "note ";
      context.editor.replaceRange(text, context.start, context.end);
      const caret = {
        line: context.start.line,
        ch: context.start.ch + text.length,
      };
      context.editor.setSelection(caret, caret);
      const view = getLastFocusedView();
      if (view) {
        const line = view.state.doc.line(
          Math.min(caret.line + 1, view.state.doc.lines),
        );
        openFrontmatterMenu(
          view,
          line.from + caret.ch,
          notePositionItems(diagramType),
          {
            tabApplies: true,
            filterable: true,
          },
        );
      }
      return;
    }

    if (value.label === "style") {
      const text = "style ";
      context.editor.replaceRange(text, context.start, context.end);
      const caret = {
        line: context.start.line,
        ch: context.start.ch + text.length,
      };
      context.editor.setSelection(caret, caret);
      const view = getLastFocusedView();
      if (view) {
        const line = view.state.doc.line(
          Math.min(caret.line + 1, view.state.doc.lines),
        );
        openStyleSymbolMenu(view, line.from + caret.ch, this.plugin.app);
      }
      return;
    }

    // Snippets: insert the template with the current line's indentation and
    // select its first placeholder; Tab/Shift-Tab move between placeholders.
    if (value.snippet) {
      const lineText = context.editor.getLine(context.start.line) ?? "";
      const parsed = parseSnippetTemplate(
        withLineAffinity(value.snippet, lineText),
      );
      context.editor.replaceRange(parsed.text, context.start, context.end);
      const slots = snippetPositions(context.start, parsed);
      setActiveSnippet(slots, getLastFocusedView());
      if (slots[0]) {
        context.editor.setSelection(
          { line: slots[0].line, ch: slots[0].ch },
          { line: slots[0].line, ch: slots[0].ch + slots[0].length },
        );
      }
      return;
    }

    context.editor.replaceRange(insert, context.start, context.end);
  }

  /**
   * Resolves the frontmatter block inside the mermaid fence that contains
   * the cursor. In notes the document is the whole note, so the `---` block
   * only exists relative to the fence content.
   */
  /** Whether the cursor sits inside the frontmatter block of its fence. */
  private isInFenceFrontmatter(
    editor: Editor,
    file: TFile | null,
    line: number,
  ): boolean {
    const fences = this.getFences(editor, file);
    const fence = fences.find(
      (item) => line >= item.contentStartLine && line <= item.contentEndLine,
    );
    if (!fence) return false;

    const count = fence.contentEndLine - fence.contentStartLine + 1;
    const localLine = line - fence.contentStartLine;
    const getLocalLine = (index: number) =>
      stripQuotePrefix(
        editor.getLine(fence.contentStartLine + index),
        fence.quoteDepth,
      ).rest;

    const block = findFrontmatterBlock(getLocalLine, count - 1);
    return (
      !!block &&
      localLine > block.start &&
      (block.end === null || localLine < block.end)
    );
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

  private getFenceDiagramType(
    editor: Editor,
    file: TFile | null,
    line: number,
  ): DiagramType | null {
    const fence = this.findEnclosingFence(editor, file, line);
    if (!fence) return null;

    const lines: string[] = [];
    for (let i = fence.contentStartLine; i <= fence.contentEndLine; i++) {
      lines.push(stripQuotePrefix(editor.getLine(i), fence.quoteDepth).rest);
    }
    return diagramTypeForCompletion(
      (index) => lines[index] ?? "",
      lines.length - 1,
      line - fence.contentStartLine,
    );
  }
}
