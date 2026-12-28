import {
  acceptCompletion,
  completionStatus,
  hasNextSnippetField,
  hasPrevSnippetField,
  startCompletion,
} from "@codemirror/autocomplete";
import { indentMore } from "@codemirror/commands";
import { Extension, Prec, Text } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { findFrontmatterBlock } from "../analysis/frontmatter";
import { extractSymbols } from "../analysis/symbols";
import {
  diagramTypeForCompletion,
  findDiagramHeader,
} from "../analysis/diagram-type";
import { t } from "../i18n";
import { isInFenceFrontmatterBlock } from "./fence-frontmatter";
import type { App } from "obsidian";
import { FrontmatterMenuItem, openFrontmatterMenu } from "./frontmatter-menu";
import {
  applyStyleProperty,
  insertNoteMenu,
  insertRectColor,
  openStylePropertyMenu,
  openStyleSymbolMenu,
} from "./mermaid-completion";
import { handleSnippetTab } from "./snippets";
import {
  canonicalQuotePrefix,
  getCachedMermaidFences,
  stripQuotePrefix,
} from "./mermaid-fence";
import {
  buildCompletionCandidates,
  CompletionCandidate,
  rankCompletionCandidates,
} from "./completion-model";
import {
  completionTokenAtEnd,
  contextBeforeInLines,
  isCompletionContextAllowed,
} from "./completion-context";
import {
  buildQueryCandidates,
  isGuardExemptQuery,
  resolveCompletionQuery,
  type CompletionQuery,
} from "./completion-query";
import {
  completionDetail,
  completionDisplayName,
} from "./completion-present";
import { openColorMenu } from "./color-menu";

function inDocumentFrontmatter(doc: Text, pos: number): boolean {
  const lineIndex = doc.lineAt(pos).number - 1;
  const block = findFrontmatterBlock(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );
  return (
    !!block &&
    lineIndex > block.start &&
    (block.end === null || lineIndex <= block.end)
  );
}

/** Shared code-completion candidates at the cursor (cursor is after the token). */
function allowedAt(view: EditorView, pos: number): boolean {
  const doc = view.state.doc;
  const line = doc.lineAt(pos);
  const fence = getCachedMermaidFences(doc).find(
    (item) => pos >= item.contentFrom && pos <= item.contentTo,
  );
  if (!fence) return false;

  const lines: string[] = [];
  for (let i = fence.contentStartLine; i <= fence.contentEndLine; i++) {
    lines.push(stripQuotePrefix(doc.line(i + 1).text, fence.quoteDepth).rest);
  }
  const stripped = stripQuotePrefix(line.text, fence.quoteDepth);
  const localLine = line.number - 1 - fence.contentStartLine;
  const localCh = Math.max(
    0,
    Math.min(stripped.rest.length, pos - line.from - stripped.prefix.length),
  );
  return isCompletionContextAllowed(
    contextBeforeInLines(lines, localLine, localCh),
  );
}

/** Context guard for the `.mmd` editor (no fence: the whole file is Mermaid). */
function allowedInDocument(view: EditorView, pos: number): boolean {
  const doc = view.state.doc;
  const line = doc.lineAt(pos);
  const lastLine = line.number - 1;
  const header = findDiagramHeader(
    (index) => doc.line(index + 1).text,
    lastLine,
  );
  const startLine = header ? header.line : 0;
  const lines: string[] = [];
  for (let i = startLine; i <= lastLine; i++) {
    lines.push(doc.line(i + 1).text);
  }
  return isCompletionContextAllowed(
    contextBeforeInLines(lines, lastLine - startLine, pos - line.from),
  );
}

function resolveSpecialAt(
  view: EditorView,
  pos: number,
  scopedToFence: boolean,
): CompletionQuery | null {
  const doc = view.state.doc;
  const line = doc.lineAt(pos);
  if (!scopedToFence) {
    const localBefore = line.text.slice(0, pos - line.from);
    const diagramType = diagramTypeForCompletion(
      (index) => doc.line(index + 1).text,
      doc.lines - 1,
      line.number - 1,
    );
    return resolveCompletionQuery({ before: localBefore, diagramType });
  }
  const fences = getCachedMermaidFences(doc);
  const fence = fences.find(
    (item) => pos >= item.contentFrom && pos <= item.contentTo,
  );
  if (!fence) return null;
  const lines: string[] = [];
  for (let i = fence.contentStartLine; i <= fence.contentEndLine; i++) {
    lines.push(stripQuotePrefix(doc.line(i + 1).text, fence.quoteDepth).rest);
  }
  const stripped = stripQuotePrefix(line.text, fence.quoteDepth);
  const localLine = line.number - 1 - fence.contentStartLine;
  const localCh = Math.max(
    0,
    Math.min(stripped.rest.length, pos - line.from - stripped.prefix.length),
  );
  const localBefore = stripped.rest.slice(0, localCh);
  const diagramType = diagramTypeForCompletion(
    (index) => lines[index] ?? "",
    lines.length - 1,
    localLine,
  );
  return resolveCompletionQuery({ before: localBefore, diagramType });
}

/** Keyword/symbol/arrow/template candidates for the floating menu. */
function floatingItems(
  view: EditorView,
  pos: number,
  app: App,
): { items: FrontmatterMenuItem[]; replaceBefore: number } {
  const doc = view.state.doc;
  const fence = getCachedMermaidFences(doc).find(
    (item) => pos >= item.contentFrom && pos <= item.contentTo,
  );
  if (!fence) return { items: [], replaceBefore: 0 };

  const line = doc.lineAt(pos);
  const { prefix, rest } = stripQuotePrefix(line.text, fence.quoteDepth);
  const localCh = Math.max(
    0,
    Math.min(rest.length, pos - line.from - prefix.length),
  );
  const localBefore = rest.slice(0, localCh);

  const lines: string[] = [];
  for (let i = fence.contentStartLine; i <= fence.contentEndLine; i++) {
    lines.push(stripQuotePrefix(doc.line(i + 1).text, fence.quoteDepth).rest);
  }
  const diagramType = diagramTypeForCompletion(
    (index) => lines[index] ?? "",
    lines.length - 1,
    line.number - 1 - fence.contentStartLine,
  );
  const quote = canonicalQuotePrefix(fence.quoteDepth);
  const special = resolveCompletionQuery({
    before: localBefore,
    diagramType,
  });
  let ranked: CompletionCandidate[];
  let replaceBefore: number;
  if (special) {
    const candidates = buildQueryCandidates(special, {
      diagramType,
      symbols:
        special.kind === "target" ? extractSymbols(lines.join("\n")) : [],
      includeColorPicker: true,
    });
    ranked = rankCompletionCandidates(candidates, special.query);
    replaceBefore = localBefore.length - special.fromOffset;
  } else {
    const token = completionTokenAtEnd(localBefore);
    const candidates = buildCompletionCandidates({
      diagramType,
      symbols: extractSymbols(lines.join("\n")),
      atLineStart:
        localBefore.slice(0, localBefore.length - (token?.query.length ?? 0))
          .trim() === "",
    });
    ranked = rankCompletionCandidates(candidates, token?.query ?? "");
    replaceBefore = token?.query.length ?? 0;
  }
  return {
    items: ranked.map((candidate) =>
      toFloatingItem(candidate, diagramType, fence.quoteDepth, quote, app),
    ),
    replaceBefore,
  };
}

function toFloatingItem(
  candidate: CompletionCandidate,
  diagramType: ReturnType<typeof diagramTypeForCompletion>,
  quoteDepth: number,
  quote: string,
  app: App,
): FrontmatterMenuItem {
  let insert = candidate.insert;
  if (candidate.kind === "template" && quoteDepth > 0) {
    insert = insert
      .split("\n")
      .map((text, index) =>
        index === 0
          ? text
          : text.length > 0
            ? `${quote}${text}`
            : quote.trimEnd(),
      )
      .join("\n");
  }
  const item: FrontmatterMenuItem = {
    label:
      candidate.group === "color-picker"
        ? t("color.moreColors")
        : candidate.label,
    insert,
    name: completionDisplayName(candidate),
    detail: completionDetail(candidate, diagramType),
    snippet: candidate.snippet,
    matchText: candidate.matchText,
    priority: candidate.priority,
    order: candidate.order,
  };

  if (candidate.group === "style-property" && candidate.styleProperty) {
    const property = candidate.styleProperty;
    item.run = (targetView, targetPos) => {
      applyStyleProperty(targetView, targetPos, targetPos, property, app);
    };
  } else if (candidate.group === "color-picker" && candidate.styleProperty) {
    const property = candidate.styleProperty;
    item.run = (targetView, targetPos) => {
      openColorMenu({
        app,
        view: targetView,
        pos: targetPos,
        format: "hex",
        mode: "full",
        onPicked: (nextPos) => {
          openStylePropertyMenu(targetView, nextPos, app, [property.name]);
        },
      });
    };
  } else if (candidate.group === "style-value" && candidate.styleProperty) {
    const property = candidate.styleProperty;
    const text = candidate.insert;
    item.run = (targetView, targetPos) => {
      targetView.dispatch({
        changes: { from: targetPos, insert: text },
        selection: { anchor: targetPos + text.length },
      });
      targetView.focus();
      openStylePropertyMenu(targetView, targetPos + text.length, app, [
        property.name,
      ]);
    };
  } else if (candidate.action === "note") {
    item.run = (targetView, targetPos) => insertNoteMenu(targetView, targetPos);
  } else if (candidate.action === "rect") {
    item.run = (targetView, targetPos) =>
      insertRectColor(targetView, targetPos, app);
  } else if (candidate.action === "style") {
    item.run = (targetView, targetPos) => {
      const text = "style ";
      targetView.dispatch({
        changes: { from: targetPos, insert: text },
        selection: { anchor: targetPos + text.length },
      });
      targetView.focus();
      openStyleSymbolMenu(targetView, targetPos + text.length, app);
    };
  }
  return item;
}

/**
 * Tab / Enter / Space / `:` completion triggers for mermaid code outside the
 * config block. Markdown notes (`scopedToFence`) open the plugin's floating
 * menu; the `.mmd` view triggers the native CM6 popup that typing already
 * uses. Keys never fire while a completion popup is open, so accepting a
 * candidate with Enter/Tab still works.
 */
export function createCodeCompletionKeys(
  app: App,
  inMermaid: (view: EditorView, pos: number) => boolean,
  scopedToFence: boolean,
  completionEnabled: () => boolean = () => true,
): Extension {
  // Popup opened by a completion trigger key (Tab / Enter / Space / `:`):
  // Tab only asks for candidates; a following Tab must not silently accept
  // the default first option unless the user typed or navigated the list.
  let completionOpenedByTrigger = false;
  let completionNavigated = false;
  let tabKeyInProgress = false;

  const resetTabPopupGuard = (): void => {
    completionOpenedByTrigger = false;
    completionNavigated = false;
  };

  const eligible = (view: EditorView, allowActivePopup: boolean): boolean => {
    if (!completionEnabled()) return false;
    const selection = view.state.selection.main;
    if (!selection.empty) return false;
    if (view.composing) return false;
    if (!allowActivePopup && completionStatus(view.state) === "active") {
      return false;
    }

    const pos = selection.from;
    if (!inMermaid(view, pos)) return false;
    const special = resolveSpecialAt(view, pos, scopedToFence);
    if (!special || !isGuardExemptQuery(special)) {
      if (scopedToFence) {
        if (!allowedAt(view, pos)) return false;
      } else if (!allowedInDocument(view, pos)) {
        return false;
      }
    }
    return scopedToFence
      ? !isInFenceFrontmatterBlock(view.state, pos)
      : !inDocumentFrontmatter(view.state.doc, pos);
  };

  /**
   * Accepts the open popup's selected candidate. `acceptCompletion` refuses
   * for 75 ms after the option list refreshed (interactionDelay), so a quick
   * Enter/Tab right after typing would otherwise fall through to a newline or
   * an indent. Retry shortly instead of losing the acceptance.
   */
  const acceptActiveCompletion = (view: EditorView): boolean => {
    if (completionStatus(view.state) !== "active") return false;
    if (acceptCompletion(view)) return true;
    window.setTimeout(() => {
      if (
        view.dom.isConnected &&
        view.hasFocus &&
        completionStatus(view.state) === "active"
      ) {
        acceptCompletion(view);
      }
    }, 90);
    return true;
  };

  /** Newline that keeps the current line's leading whitespace. */
  const insertNewlineKeepingIndent = (view: EditorView): void => {
    const pos = view.state.selection.main.from;
    const line = view.state.doc.lineAt(pos);
    const indent = /^[ \t]*/.exec(line.text)?.[0] ?? "";
    view.dispatch({
      changes: { from: pos, insert: `\n${indent}` },
      selection: { anchor: pos + 1 + indent.length },
      scrollIntoView: true,
    });
  };

  const fire = (view: EditorView): void => {
    if (!completionEnabled()) return;
    if (!scopedToFence) {
      startCompletion(view);
      return;
    }
    const pos = view.state.selection.main.from;
    const { items, replaceBefore } = floatingItems(view, pos, app);
    if (items.length > 0) {
      openFrontmatterMenu(view, pos, items, {
        filterable: true,
        replaceBefore,
        filterAnchor: pos - replaceBefore,
      });
    }
  };

  const keymapExtension = Prec.highest(
    keymap.of([
      {
        key: "ArrowDown",
        run: (view) => {
          if (completionStatus(view.state) === "active") completionNavigated = true;
          return false;
        },
      },
      {
        key: "ArrowUp",
        run: (view) => {
          if (completionStatus(view.state) === "active") completionNavigated = true;
          return false;
        },
      },
      {
        key: "PageDown",
        run: (view) => {
          if (completionStatus(view.state) === "active") completionNavigated = true;
          return false;
        },
      },
      {
        key: "PageUp",
        run: (view) => {
          if (completionStatus(view.state) === "active") completionNavigated = true;
          return false;
        },
      },
      {
        key: "Tab",
        run: (view) => {
          // Markdown editors: Tab walks the placeholders of the last
          // accepted snippet before any other Tab behavior.
          if (handleSnippetTab(view, false)) return true;
          if (!eligible(view, true)) return false;
          // Inside an active snippet Tab moves to the next placeholder.
          if (
            hasNextSnippetField(view.state) ||
            hasPrevSnippetField(view.state)
          ) {
            return false;
          }
          // Popup opened by a trigger key (Tab/Enter/Space/`:`): another Tab
          // indents instead of accepting the default first candidate.
          // Accepting resumes after typing or explicit arrow navigation.
          if (
            completionStatus(view.state) === "active" &&
            completionOpenedByTrigger &&
            !completionNavigated
          ) {
            tabKeyInProgress = true;
            indentMore(view);
            tabKeyInProgress = false;
            fire(view);
            return true;
          }
          // An open popup hands Tab its selected candidate; otherwise Tab
          // indents and re-opens completion.
          if (acceptActiveCompletion(view)) {
            resetTabPopupGuard();
            return true;
          }
          tabKeyInProgress = true;
          indentMore(view);
          tabKeyInProgress = false;
          fire(view);
          if (!scopedToFence) {
            completionOpenedByTrigger = true;
            completionNavigated = false;
          }
          return true;
        },
      },
      {
        key: "Enter",
        run: (view) => {
          if (!eligible(view, true)) return false;
          if (acceptActiveCompletion(view)) {
            resetTabPopupGuard();
            return true;
          }
          insertNewlineKeepingIndent(view);
          fire(view);
          if (!scopedToFence) {
            completionOpenedByTrigger = true;
            completionNavigated = false;
          }
          return true;
        },
      },
      {
        key: "Space",
        run: (view) => {
          if (!eligible(view, false)) return false;
          const pos = view.state.selection.main.from;
          view.dispatch({
            changes: { from: pos, insert: " " },
            selection: { anchor: pos + 1 },
          });
          fire(view);
          if (!scopedToFence) {
            completionOpenedByTrigger = true;
            completionNavigated = false;
          }
          return true;
        },
      },
      {
        key: ":",
        run: (view) => {
          if (!eligible(view, false)) return false;
          const pos = view.state.selection.main.from;
          view.dispatch({
            changes: { from: pos, insert: ":" },
            selection: { anchor: pos + 1 },
          });
          fire(view);
          if (!scopedToFence) {
            completionOpenedByTrigger = true;
            completionNavigated = false;
          }
          return true;
        },
      },
      {
        key: "Shift-Tab",
        run: (view: EditorView) => handleSnippetTab(view, true),
      },
    ]),
  );

  const guardListener = EditorView.updateListener.of((update) => {
    if (!completionOpenedByTrigger && !completionNavigated) return;
    if (tabKeyInProgress) return;
    if (
      update.docChanged ||
      completionStatus(update.state) === null
    ) {
      resetTabPopupGuard();
    }
  });

  return [keymapExtension, guardListener];
}
