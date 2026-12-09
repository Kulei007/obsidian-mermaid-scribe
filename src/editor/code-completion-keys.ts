import { completionStatus, startCompletion } from "@codemirror/autocomplete";
import { indentMore, insertNewlineAndIndent } from "@codemirror/commands";
import { Extension, Prec, Text } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { findFrontmatterBlock } from "../analysis/frontmatter";
import { extractSymbols } from "../analysis/symbols";
import { DIAGRAM_TEMPLATES } from "../templates";
import { symbolKindLabel, t, templateLabel } from "../i18n";
import { isInFenceFrontmatterBlock } from "./fence-frontmatter";
import { FrontmatterMenuItem, openFrontmatterMenu } from "./frontmatter-menu";
import { ARROWS, KEYWORDS } from "./mermaid-completion";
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
function floatingItems(view: EditorView, pos: number): FrontmatterMenuItem[] {
  const doc = view.state.doc;
  const fence = getCachedMermaidFences(doc).find(
    (item) => pos >= item.contentFrom && pos <= item.contentTo,
  );
  if (!fence) return [];

  const line = doc.lineAt(pos);
  const { prefix } = stripQuotePrefix(line.text, fence.quoteDepth);
  const atLineStart = line.text.slice(prefix.length, pos - line.from).trim() === "";

  const items: FrontmatterMenuItem[] = [];

  if (atLineStart) {
    const quote = canonicalQuotePrefix(fence.quoteDepth);
    for (const template of DIAGRAM_TEMPLATES) {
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

  const lines: string[] = [];
  for (let i = fence.contentStartLine; i <= fence.contentEndLine; i++) {
    lines.push(stripQuotePrefix(doc.line(i + 1).text, fence.quoteDepth).rest);
  }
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
    items.push({
      label: keyword,
      insert: keyword,
      detail: t("completion.keywordDetail"),
    });
  });
  ARROWS.forEach((arrow) => {
    items.push({
      label: arrow,
      insert: arrow,
      detail: t("completion.arrowDetail"),
    });
  });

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
  inMermaid: (view: EditorView, pos: number) => boolean,
  scopedToFence: boolean,
): Extension {
  const eligible = (view: EditorView): boolean => {
    const selection = view.state.selection.main;
    if (!selection.empty) return false;
    if (view.composing) return false;
    // Only an open popup claims Tab/Enter (accepting a candidate). A pending
    // popup must not swallow the trigger — `startCompletion` opens it at once.
    if (completionStatus(view.state) === "active") return false;

    const pos = selection.from;
    if (!inMermaid(view, pos)) return false;
    return scopedToFence
      ? !isInFenceFrontmatterBlock(view.state, pos)
      : !inDocumentFrontmatter(view.state.doc, pos);
  };

  const fire = (view: EditorView): void => {
    if (!scopedToFence) {
      startCompletion(view);
      return;
    }
    const pos = view.state.selection.main.from;
    const items = floatingItems(view, pos);
    if (items.length > 0) {
      openFrontmatterMenu(view, pos, items);
    }
  };

  return Prec.highest(
    keymap.of([
      {
        key: "Tab",
        run: (view) => {
          if (!eligible(view)) return false;
          indentMore(view);
          fire(view);
          return true;
        },
      },
      {
        key: "Enter",
        run: (view) => {
          if (!eligible(view)) return false;
          insertNewlineAndIndent(view);
          fire(view);
          return true;
        },
      },
      {
        key: "Space",
        run: (view) => {
          if (!eligible(view)) return false;
          const pos = view.state.selection.main.from;
          view.dispatch({
            changes: { from: pos, insert: " " },
            selection: { anchor: pos + 1 },
          });
          fire(view);
          return true;
        },
      },
      {
        key: ":",
        run: (view) => {
          if (!eligible(view)) return false;
          const pos = view.state.selection.main.from;
          view.dispatch({
            changes: { from: pos, insert: ":" },
            selection: { anchor: pos + 1 },
          });
          fire(view);
          return true;
        },
      },
    ]),
  );
}
