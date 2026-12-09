import { EditorState } from "@codemirror/state";
import {
  findFrontmatterBlock,
  FrontmatterCompletion,
  getFrontmatterCompletion,
} from "../analysis/frontmatter";
import { getCachedMermaidFences, stripQuotePrefix } from "./mermaid-fence";

/** Whether `pos` sits strictly between the `---` markers of its fence. */
export function isInFenceFrontmatterBlock(
  state: EditorState,
  pos: number,
): boolean {
  const doc = state.doc;
  const fence = getCachedMermaidFences(doc).find(
    (item) => pos >= item.contentFrom && pos <= item.contentTo,
  );
  if (!fence || fence.contentEndLine < fence.contentStartLine) return false;

  const localLine = doc.lineAt(pos).number - 1 - fence.contentStartLine;
  const count = fence.contentEndLine - fence.contentStartLine + 1;
  const getLocalLine = (index: number) =>
    stripQuotePrefix(
      doc.line(fence.contentStartLine + index + 1).text,
      fence.quoteDepth,
    ).rest;

  const block = findFrontmatterBlock(getLocalLine, count - 1);
  return (
    !!block &&
    localLine > block.start &&
    (block.end === null || localLine < block.end)
  );
}

/**
 * Frontmatter completion scoped to the mermaid fence that contains `pos`.
 * In Markdown notes the document is the whole note, so the `---` block must
 * be resolved relative to the fence content, not the document start.
 */
export function frontmatterCompletionInFence(
  state: EditorState,
  pos: number,
): FrontmatterCompletion | null {
  const doc = state.doc;
  const fence = getCachedMermaidFences(doc).find(
    (item) => pos >= item.contentFrom && pos <= item.contentTo,
  );
  if (!fence || fence.contentEndLine < fence.contentStartLine) return null;

  const line = doc.lineAt(pos);
  const localLine = line.number - 1 - fence.contentStartLine;
  const { prefix } = stripQuotePrefix(line.text, fence.quoteDepth);
  const localCh = pos - line.from - prefix.length;

  const count = fence.contentEndLine - fence.contentStartLine + 1;
  const getLocalLine = (index: number) =>
    stripQuotePrefix(
      doc.line(fence.contentStartLine + index + 1).text,
      fence.quoteDepth,
    ).rest;

  return getFrontmatterCompletion(
    getLocalLine,
    count - 1,
    localLine,
    Math.max(0, localCh),
  );
}
