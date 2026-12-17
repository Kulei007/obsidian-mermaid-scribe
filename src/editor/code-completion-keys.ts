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
  isArrowApplicable,
  isKeywordApplicable,
  isTemplateApplicable,
} from "../analysis/diagram-type";
import { DIAGRAM_TEMPLATES } from "../templates";
import {
  arrowDetail,
  keywordDetail,
  symbolKindLabel,
  t,
  templateLabel,
} from "../i18n";
import { isInFenceFrontmatterBlock } from "./fence-frontmatter";
import type { App } from "obsidian";
import { FrontmatterMenuItem, openFrontmatterMenu } from "./frontmatter-menu";
import {
  ARROWS,
  insertNoteMenu,
  insertRectColor,
  KEYWORDS,
  openStyleSymbolMenu,
} from "./mermaid-completion";
import { handleSnippetTab, KEYWORD_SNIPPETS } from "./snippets";
import {
  canonicalQuotePrefix,
  getCachedMermaidFences,
  stripQuotePrefix,
} from "./mermaid-fence";

function inDocumentFrontmatter(doc: Text, pos: number): boolean {
  const lineIndex = doc.lineAt(pos).number - 1;
  const block = findFrontmatterBlock(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );
  return (
    !!block &&
    lineIndex > block.start &&
    (block.end === null || lineIndex < block.end)
  );
}

/** Keyword/symbol/arrow/template candidates for the floating menu. */
function floatingItems(
  view: EditorView,
  pos: number,
  app: App,
): FrontmatterMenuItem[] {
  const doc = view.state.doc;
  const fence = getCachedMermaidFences(doc).find(
    (item) => pos >= item.contentFrom && pos <= item.contentTo,
  );
  if (!fence) return [];

  const line = doc.lineAt(pos);
  const { prefix } = stripQuotePrefix(line.text, fence.quoteDepth);
  const atLineStart = line.text.slice(prefix.length, pos - line.from).trim() === "";

  const items: FrontmatterMenuItem[] = [];

  const lines: string[] = [];
  for (let i = fence.contentStartLine; i <= fence.contentEndLine; i++) {
    lines.push(stripQuotePrefix(doc.line(i + 1).text, fence.quoteDepth).rest);
  }
  const diagramType = diagramTypeForCompletion(
    (index) => lines[index] ?? "",
    lines.length - 1,
    line.number - 1 - fence.contentStartLine,
  );
  const keywordNames = new Set(KEYWORDS);
  const seen = new Set<string>();
  for (const symbol of extractSymbols(lines.join("\n"))) {
    if (symbol.kind === "member") continue;
    if (seen.has(symbol.name) || keywordNames.has(symbol.name)) continue;
    seen.add(symbol.name);
    items.push({
      label: symbol.name,
      insert: symbol.name,
      name: symbol.label,
      detail: t("completion.symbolDetail", {
        kind: symbolKindLabel(symbol.kind),
        line: symbol.line,
      }),
    });
  }

  KEYWORDS.forEach((keyword) => {
    if (!isKeywordApplicable(keyword, diagramType)) return;
    if (keyword === "note") {
      items.push({
        label: keyword,
        insert: keyword,
        detail: keywordDetail(keyword),
        run: (targetView, targetPos) => insertNoteMenu(targetView, targetPos),
      });
      return;
    }
    if (keyword === "rect") {
      items.push({
        label: keyword,
        insert: keyword,
        detail: keywordDetail(keyword),
        run: (targetView, targetPos) =>
          insertRectColor(targetView, targetPos, app),
      });
      return;
    }
    if (keyword === "style") {
      items.push({
        label: keyword,
        insert: keyword,
        detail: keywordDetail(keyword),
        run: (targetView, targetPos) => {
          const text = "style ";
          targetView.dispatch({
            changes: { from: targetPos, insert: text },
            selection: { anchor: targetPos + text.length },
          });
          targetView.focus();
          openStyleSymbolMenu(targetView, targetPos + text.length, app);
        },
      });
      return;
    }
    items.push({
      label: keyword,
      insert: keyword,
      detail: keywordDetail(keyword),
      snippet: KEYWORD_SNIPPETS[keyword],
    });
  });
  ARROWS.forEach((arrow) => {
    if (!isArrowApplicable(arrow, diagramType)) return;
    items.push({
      label: arrow,
      insert: arrow,
      detail: arrowDetail(arrow, diagramType),
    });
  });

  // Templates go last so a quick Enter accept picks a word, not a template.
  if (atLineStart) {
    const quote = canonicalQuotePrefix(fence.quoteDepth);
    for (const template of DIAGRAM_TEMPLATES) {
      if (!isTemplateApplicable(template.header, diagramType)) continue;
      const block = `${template.header}\n${template.body}`;
      const insert =
        fence.quoteDepth > 0
          ? block
              .split("\n")
              .map((text) => (text.length > 0 ? `${quote}${text}` : quote.trimEnd()))
              .join("\n")
          : block;
      items.push({
        label: template.header,
        insert,
        name: templateLabel(template),
        detail: t("completion.templateDetail"),
      });
    }
  }

  return items;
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
    const selection = view.state.selection.main;
    if (!selection.empty) return false;
    if (view.composing) return false;
    if (!allowActivePopup && completionStatus(view.state) === "active") {
      return false;
    }

    const pos = selection.from;
    if (!inMermaid(view, pos)) return false;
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
    if (!scopedToFence) {
      startCompletion(view);
      return;
    }
    const pos = view.state.selection.main.from;
    const items = floatingItems(view, pos, app);
    if (items.length > 0) {
      openFrontmatterMenu(view, pos, items, { filterable: true });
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
