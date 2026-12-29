import {
  Editor,
  EditorPosition,
  EditorSuggest,
  EditorSuggestContext,
  EditorSuggestTriggerInfo,
  TFile,
} from "obsidian";
import { extractSymbols, MermaidSymbol } from "../analysis/symbols";
import {
  DiagramType,
  diagramTypeForCompletion,
} from "../analysis/diagram-type";
import {
  canonicalQuotePrefix,
  FenceLines,
  scanMermaidFences,
  stripQuotePrefix,
} from "./mermaid-fence";
import {
  CompletionCandidate,
  buildCompletionCandidates,
  DEFAULT_COMPLETION_LIMIT,
  rankCompletionCandidates,
} from "./completion-model";
import {
  completionTokenAtEnd,
  contextBeforeInLines,
  getCompletionContextState,
} from "./completion-context";
import {
  buildQueryCandidates,
  isGuardExemptQuery,
  resolveCompletionQuery,
} from "./completion-query";
import {
  completionDetail,
  completionDisplayName,
} from "./completion-present";
import {
  applyStyleProperty,
  notePositionItems,
  openStylePropertyMenu,
  openStyleSymbolMenu,
} from "./mermaid-completion";
import {
  isFilterSessionActive,
  isInsertGuardActive,
  openFrontmatterMenu,
} from "./frontmatter-menu";
import {
  endPositionAfterText,
  getLastFocusedView,
  parseSnippetTemplate,
  setActiveSnippet,
  snippetPositions,
  withLineAffinity,
} from "./snippets";
import { openColorMenu } from "./color-menu";
import { insertRectBlockEnd } from "./rect-block";
import {
  findFrontmatterBlock,
  FRONTMATTER_SNIPPET,
} from "../analysis/frontmatter";
import { t } from "../i18n";
import type MermaidScribePlugin from "../main";

export type MermaidSuggestion = CompletionCandidate;

interface FenceContent {
  /** Quote-stripped content lines. */
  lines: string[];
  text: string;
  symbols?: MermaidSymbol[];
}

interface EditorSnapshot {
  lineCount: number;
  rawLines: string[];
  fences: FenceLines[];
  contents: Map<number, FenceContent>;
}

interface ResolvedPosition {
  snapshot: EditorSnapshot;
  fence: FenceLines;
  content: FenceContent;
  localLine: number;
  localCh: number;
  /** Code before the raw cursor position, with the blockquote prefix removed. */
  localBefore: string;
}

/**
 * Suggestion popup inside ```mermaid fences in Markdown notes.
 * Obsidian does not consume CodeMirror `languageData` autocomplete sources,
 * so completion is implemented through the public EditorSuggest API, which
 * works in both Live Preview and Source mode.
 */
export class MermaidEditorSuggest extends EditorSuggest<MermaidSuggestion> {
  // Per-editor snapshots, invalidated on real document changes. The previous
  // path + lineCount + 1s TTL cache could reuse stale document structure when
  // two edits had the same line count.
  private readonly snapshots = new WeakMap<Editor, EditorSnapshot>();

  constructor(private readonly plugin: MermaidScribePlugin) {
    super(plugin.app);
    this.limit = DEFAULT_COMPLETION_LIMIT;
    plugin.registerEvent(
      plugin.app.workspace.on("editor-change", (editor) => {
        this.snapshots.delete(editor);
      }),
    );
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

    const resolved = this.resolveAt(editor, cursor.line, cursor.ch);
    if (!resolved) return null;
    const { content, localLine, localCh, localBefore } = resolved;

    // Inside the frontmatter block the plugin's own floating menu handles all
    // completion (keys/values); never open a second suggestion popup here.
    if (this.isInContentFrontmatter(content, localLine)) return null;

    // `---` on the first content line suggests the full config block.
    const dashMatch = /^-{1,3}$/.exec(localBefore);
    if (
      dashMatch &&
      content.lines
        .slice(0, localLine)
        .every((line) => line.trim() === "")
    ) {
      return {
        start: { line: cursor.line, ch: cursor.ch - dashMatch[0].length },
        end: cursor,
        query: dashMatch[0],
      };
    }

    const diagramType = diagramTypeForCompletion(
      (index) => content.lines[index] ?? "",
      content.lines.length - 1,
      localLine,
    );
    const special = resolveCompletionQuery({
      before: localBefore,
      diagramType,
    });
    if (special) {
      if (!isGuardExemptQuery(special)) {
        const contextBefore = contextBeforeInLines(
          content.lines,
          localLine,
          localCh,
        );
        if (!getCompletionContextState(contextBefore).allowed) return null;
      }
      return {
        start: { line: cursor.line, ch: cursor.ch - special.query.length },
        end: cursor,
        query: special.query,
      };
    }

    const contextBefore = contextBeforeInLines(
      content.lines,
      localLine,
      localCh,
    );
    if (!getCompletionContextState(contextBefore).allowed) return null;

    const token = completionTokenAtEnd(localBefore);
    if (!token) return null;
    return {
      start: { line: cursor.line, ch: cursor.ch - token.query.length },
      end: cursor,
      query: token.query,
    };
  }

  override getSuggestions(context: EditorSuggestContext): MermaidSuggestion[] {
    if (!this.plugin.settings.mdCompletionEnabled) return [];
    const resolved = this.resolveAt(
      context.editor,
      context.end.line,
      context.end.ch,
    );
    if (!resolved) return [];
    const { content, localLine, localBefore } = resolved;
    const query = context.query;
    if (this.isInContentFrontmatter(content, localLine)) return [];

    if (
      /^-{1,3}$/.test(query) &&
      content.lines
        .slice(0, localLine)
        .every((line) => line.trim() === "")
    ) {
      return [this.dashSuggestion()];
    }

    const diagramType = diagramTypeForCompletion(
      (index) => content.lines[index] ?? "",
      content.lines.length - 1,
      localLine,
    );
    const special = resolveCompletionQuery({
      before: localBefore,
      diagramType,
    });
    if (special) {
      const candidates = buildQueryCandidates(special, {
        diagramType,
        symbols: special.kind === "target" ? this.getSymbols(content) : [],
        includeColorPicker: true,
      });
      return rankCompletionCandidates(
        candidates,
        special.query,
        this.limit || DEFAULT_COMPLETION_LIMIT,
      ).map((candidate) => this.present(candidate, diagramType));
    }

    const candidates = buildCompletionCandidates({
      diagramType,
      symbols: this.getSymbols(content),
      atLineStart:
        localBefore.slice(0, localBefore.length - query.length).trim() === "",
    });
    return rankCompletionCandidates(
      candidates,
      query,
      this.limit || DEFAULT_COMPLETION_LIMIT,
    ).map((candidate) => this.present(candidate, diagramType));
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

    let insert = value.insert || value.label;

    if (value.group === "style-property" && value.styleProperty) {
      const view = getLastFocusedView();
      if (!view) return;
      const line = view.state.doc.line(
        Math.min(context.start.line + 1, view.state.doc.lines),
      );
      applyStyleProperty(
        view,
        line.from + context.start.ch,
        line.from + context.end.ch,
        value.styleProperty,
        this.plugin.app,
      );
      return;
    }

    if (value.group === "color-picker" && value.styleProperty) {
      const view = getLastFocusedView();
      if (!view) return;
      const line = view.state.doc.line(
        Math.min(context.start.line + 1, view.state.doc.lines),
      );
      const property = value.styleProperty;
      openColorMenu({
        app: this.plugin.app,
        view,
        pos: line.from + context.start.ch,
        format: "hex",
        mode: "full",
        replaceRange: {
          from: line.from + context.start.ch,
          to: line.from + context.end.ch,
        },
        onPicked: (nextPos) => {
          openStylePropertyMenu(view, nextPos, this.plugin.app, [property.name]);
        },
      });
      return;
    }

    if (value.group === "style-value" && value.styleProperty) {
      const view = getLastFocusedView();
      if (!view) return;
      const line = view.state.doc.line(
        Math.min(context.start.line + 1, view.state.doc.lines),
      );
      const from = line.from + context.start.ch;
      const to = line.from + context.end.ch;
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
      });
      view.focus();
      openStylePropertyMenu(
        view,
        from + insert.length,
        this.plugin.app,
        [value.styleProperty.name],
      );
      return;
    }

    if (insert.includes("\n")) {
      const fence = this.findEnclosingFence(
        context.editor,
        context.start.line,
      );
      const depth = fence?.quoteDepth ?? 0;
      if (depth > 0) {
        const prefix = canonicalQuotePrefix(depth);
        insert = insert
          .split("\n")
          .map((line, index) =>
            index === 0
              ? line
              : line.length > 0
                ? `${prefix}${line}`
                : prefix.trimEnd(),
          )
          .join("\n");
      }
    }

    // Chained keyword flows (the Markdown side drives them through the
    // editor API + the plugin's floating menus):
    //   rect → `rect rgba(` and the color components menu
    //   note → `note ` and the placement menu (over / right of / left of)
    if (value.action === "rect") {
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
          onPicked: (nextPos) => {
            insertRectBlockEnd(view, nextPos);
          },
        });
      }
      return;
    }

    if (value.action === "note") {
      const diagramType = this.getDiagramTypeAt(
        context.editor,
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

    if (value.action === "style") {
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
      const view = getLastFocusedView();
      setActiveSnippet(
        slots,
        view,
        endPositionAfterText(context.start, parsed.text),
      );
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

  private dashSuggestion(): MermaidSuggestion {
    return {
      label: "---",
      insert: FRONTMATTER_SNIPPET,
      detail: t("completion.frontmatterSnippet"),
      kind: "keyword",
      priority: 0,
      order: 0,
      matchText: "---",
    };
  }

  private present(
    candidate: MermaidSuggestion,
    diagramType: DiagramType | null,
  ): MermaidSuggestion {
    return {
      ...candidate,
      label:
        candidate.group === "color-picker"
          ? t("color.moreColors")
          : candidate.label,
      name: completionDisplayName(candidate),
      detail: completionDetail(candidate, diagramType),
    };
  }

  private isInContentFrontmatter(
    content: FenceContent,
    localLine: number,
  ): boolean {
    const block = findFrontmatterBlock(
      (index) => content.lines[index] ?? "",
      content.lines.length - 1,
    );
    return (
      !!block &&
      localLine > block.start &&
      (block.end === null || localLine <= block.end)
    );
  }

  private getSnapshot(editor: Editor, line: number): EditorSnapshot {
    const cached = this.snapshots.get(editor);
    const lineCount = editor.lineCount();
    if (
      cached &&
      cached.lineCount === lineCount &&
      cached.rawLines[line] === editor.getLine(line)
    ) {
      return cached;
    }

    const rawLines: string[] = [];
    for (let i = 0; i < lineCount; i++) rawLines.push(editor.getLine(i));
    const snapshot: EditorSnapshot = {
      lineCount,
      rawLines,
      fences: scanMermaidFences(rawLines),
      contents: new Map(),
    };
    this.snapshots.set(editor, snapshot);
    return snapshot;
  }

  private getFenceContent(
    snapshot: EditorSnapshot,
    fence: FenceLines,
  ): FenceContent {
    const cached = snapshot.contents.get(fence.startLine);
    if (cached) return cached;

    const lines: string[] = [];
    for (
      let i = fence.contentStartLine;
      i <= fence.contentEndLine;
      i++
    ) {
      lines.push(
        stripQuotePrefix(snapshot.rawLines[i], fence.quoteDepth).rest,
      );
    }
    const content: FenceContent = { lines, text: lines.join("\n") };
    snapshot.contents.set(fence.startLine, content);
    return content;
  }

  private getSymbols(content: FenceContent): MermaidSymbol[] {
    if (!content.symbols) content.symbols = extractSymbols(content.text);
    return content.symbols;
  }

  private findEnclosingFence(
    editor: Editor,
    line: number,
  ): FenceLines | null {
    const snapshot = this.getSnapshot(editor, line);
    return (
      snapshot.fences.find(
        (fence) =>
          line >= fence.contentStartLine && line <= fence.contentEndLine,
      ) ?? null
    );
  }

  private resolveAt(
    editor: Editor,
    line: number,
    ch: number,
  ): ResolvedPosition | null {
    const snapshot = this.getSnapshot(editor, line);
    const fence = snapshot.fences.find(
      (item) => line >= item.contentStartLine && line <= item.contentEndLine,
    );
    if (!fence) return null;

    const content = this.getFenceContent(snapshot, fence);
    const localLine = line - fence.contentStartLine;
    const rawLine = snapshot.rawLines[line] ?? "";
    const stripped = stripQuotePrefix(rawLine, fence.quoteDepth);
    const localCh = Math.max(
      0,
      Math.min(stripped.rest.length, ch - stripped.prefix.length),
    );
    return {
      snapshot,
      fence,
      content,
      localLine,
      localCh,
      localBefore: stripped.rest.slice(0, localCh),
    };
  }

  private getDiagramTypeAt(
    editor: Editor,
    line: number,
  ): DiagramType | null {
    const resolved = this.resolveAt(editor, line, editor.getLine(line).length);
    if (!resolved) return null;
    return diagramTypeForCompletion(
      (index) => resolved.content.lines[index] ?? "",
      resolved.content.lines.length - 1,
      resolved.localLine,
    );
  }
}
