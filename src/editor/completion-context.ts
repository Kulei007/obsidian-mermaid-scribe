/**
 * Pure text helpers shared by every completion entry point. They decide
 * whether the caret is in code (not a label, string, or comment) and which
 * partial token the popup should replace.
 */

const WORD_TRIGGER_RE = /([A-Za-z_][\w-]*)$/;
const ARROW_TRIGGER_RE = /([-.=>|<*o][-.=>|<ox{}]*)$/;

function looksLikeArrow(query: string): boolean {
  return (
    /[<>=]/.test(query) ||
    /^(?:--|-\.|==|\|\||\*--|o--|\.\.)/.test(query)
  );
}

export interface CompletionToken {
  query: string;
  /** Offset into the line's code text where the replaced token starts. */
  fromOffset: number;
  kind: "word" | "arrow";
}

/**
 * Returns the partial token before the caret. When both patterns match, the
 * longer (earlier-starting) one wins, with words preferred on a tie. This
 * makes `--o` an arrow while keeping identifiers such as `A-o` as words.
 */
export function completionTokenAtEnd(before: string): CompletionToken | null {
  const word = WORD_TRIGGER_RE.exec(before);
  const arrow = ARROW_TRIGGER_RE.exec(before);
  if (!word && !arrow) return null;

  if (word && arrow) {
    if (looksLikeArrow(arrow[1]) || arrow.index < word.index) {
      return {
        query: arrow[1],
        fromOffset: arrow.index,
        kind: "arrow",
      };
    }
    return { query: word[1], fromOffset: word.index, kind: "word" };
  }
  if (word) {
    return { query: word[1], fromOffset: word.index, kind: "word" };
  }
  return { query: arrow![1], fromOffset: arrow!.index, kind: "arrow" };
}

export interface CompletionContextState {
  allowed: boolean;
  inQuote: boolean;
  bracketDepth: number;
  pipeOpen: boolean;
  curlyDepth: number;
  inComment: boolean;
}

/**
 * Scans the code from the diagram content start up to the caret.
 *
 * Tracked constructs:
 * - `"..."` strings (may span lines; a backslash-escaped quote is ignored)
 * - `[...]` and `(...)` labels (may span lines)
 * - `|...|` edge labels (per line)
 * - `{...}` labels on the current line, ignoring ER crow's-foot tokens
 *   (`o{`, `|{`, `}|`, `}o`) and class/state block braces on earlier lines
 * - `%%` comments through the end of the line
 */
export function getCompletionContextState(
  beforeCursor: string,
): CompletionContextState {
  let inQuote = false;
  let bracketDepth = 0;
  let pipeOpen = false;
  let curlyDepth = 0;
  let inComment = false;

  const lines = beforeCursor.split("\n");
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const isLastLine = lineIndex === lines.length - 1;
    pipeOpen = false;
    curlyDepth = 0;
    inComment = false;
    let quoteStart = 0;

    if (!inQuote && line.trimStart().startsWith("%%")) {
      if (isLastLine) inComment = true;
      continue;
    }

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      const next = line[i + 1];
      if (inQuote) {
        if (char === '"' && !isEscaped(line, i, quoteStart)) {
          inQuote = false;
        }
        continue;
      }
      if (char === "%" && next === "%") {
        if (isLastLine) {
          inComment = true;
          break;
        }
        break;
      }
      if (char === '"') {
        inQuote = true;
        quoteStart = i;
        continue;
      }
      if (char === "[") bracketDepth++;
      else if (char === "]") bracketDepth = Math.max(0, bracketDepth - 1);
      else if (char === "(") bracketDepth++;
      else if (char === ")") bracketDepth = Math.max(0, bracketDepth - 1);
      else if (char === "|") {
        // Entity-relationship cardinality markers use pipes as crow's-foot
        // syntax (`||--o{`, `|{`, `}o`), not as edge-label delimiters.
        // Class inheritance arrows (`<|--`, `--|>`, `<|..`, `..|>`) also
        // contain a pipe that is not a flowchart edge-label delimiter.
        const erCardinality =
          next === "|" ||
          next === "{" ||
          next === "}" ||
          line[i - 1] === "|" ||
          line[i - 1] === "{" ||
          line[i - 1] === "}" ||
          line[i - 1] === "o";
        const erLeftZeroOrOne =
          next === "o" && (line[i + 2] === "-" || line[i + 2] === ".");
        const classInheritancePipe =
          (line[i - 1] === "<" && (next === "-" || next === ".")) ||
          ((line[i - 1] === "-" || line[i - 1] === ".") && next === ">");
        if (!erCardinality && !erLeftZeroOrOne && !classInheritancePipe) {
          pipeOpen = !pipeOpen;
        }
      }
      else if (char === "{") {
        const erOpen = i > 0 && (line[i - 1] === "o" || line[i - 1] === "|");
        if (!erOpen) curlyDepth++;
      } else if (char === "}") {
        const erClose = next === "|" || next === "o";
        if (!erClose) curlyDepth = Math.max(0, curlyDepth - 1);
      }
    }
    if (!isLastLine) {
      pipeOpen = false;
      curlyDepth = 0;
      inComment = false;
    }
  }

  const allowed =
    !inQuote &&
    bracketDepth === 0 &&
    !pipeOpen &&
    curlyDepth === 0 &&
    !inComment;
  return { allowed, inQuote, bracketDepth, pipeOpen, curlyDepth, inComment };
}

function isEscaped(line: string, index: number, floor: number): boolean {
  let slashes = 0;
  for (let i = index - 1; i >= floor && line[i] === "\\"; i--) slashes++;
  return slashes % 2 === 1;
}

export function isCompletionContextAllowed(beforeCursor: string): boolean {
  return getCompletionContextState(beforeCursor).allowed;
}

/** Joins whole lines before `lineIndex` and the code prefix of that line. */
export function contextBeforeInLines(
  lines: string[],
  lineIndex: number,
  ch: number,
): string {
  const before: string[] = [];
  for (let i = 0; i < lineIndex; i++) before.push(lines[i] ?? "");
  const current = lines[lineIndex] ?? "";
  before.push(current.slice(0, Math.max(0, ch)));
  return before.join("\n");
}
