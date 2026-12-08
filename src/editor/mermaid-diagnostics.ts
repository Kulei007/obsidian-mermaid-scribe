import { Diagnostic, linter } from "@codemirror/lint";
import type { Text } from "@codemirror/state";
import { getMermaidFences, stripQuotePrefix } from "./mermaid-fence";
import {
  findThemeAssignment,
  findThemeVariablesMisuse,
  findValueQuoteIssues,
  FrontmatterQuoteIssueKind,
} from "../analysis/frontmatter";
import { t } from "../i18n";

interface MermaidGlobal {
  parse?: (text: string) => unknown;
}

interface MermaidParseFailure {
  message: string;
  /** 1-based line inside the parsed snippet. */
  line?: number;
  column?: number;
}

function getMermaidParse(): ((text: string) => unknown) | null {
  const mermaid = (window as unknown as { mermaid?: MermaidGlobal }).mermaid;
  return typeof mermaid?.parse === "function" ? mermaid.parse.bind(mermaid) : null;
}

/** Diagnostics degrade gracefully when Obsidian's bundled Mermaid is absent. */
export function isMermaidParserAvailable(): boolean {
  return getMermaidParse() !== null;
}

const LINE_PATTERNS: RegExp[] = [
  /parse error on line (\d+)/i,
  /at line (\d+)(?:\s*,?\s*column (\d+))?/i,
  /line (\d+)(?:\s*,?\s*column (\d+))?/i,
];

function extractLine(message: string): { line?: number; column?: number } {
  for (const pattern of LINE_PATTERNS) {
    const match = pattern.exec(message);
    if (match) {
      return {
        line: Number(match[1]),
        column: match[2] === undefined ? undefined : Number(match[2]),
      };
    }
  }
  return {};
}

async function parseWithError(code: string): Promise<MermaidParseFailure | null> {
  const parse = getMermaidParse();
  if (!parse) return null;

  try {
    const result = await Promise.resolve(parse(code));
    if (result === false) return { message: "Mermaid syntax error" };
    return null;
  } catch (error) {
    const typed = error as {
      message?: string;
      hash?: { loc?: { first_line?: number; first_column?: number } };
    };
    const message = typed?.message ?? String(error);
    const loc = typed?.hash?.loc;
    const parsed = extractLine(message);
    return {
      message,
      line: loc?.first_line ?? parsed.line,
      column: loc?.first_column ?? parsed.column,
    };
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function lineDiagnostic(doc: Text, lineNo: number, message: string): Diagnostic {
  const line = doc.line(clamp(lineNo, 1, doc.lines));
  return { from: line.from, to: line.to, severity: "error", message };
}

function themeWarningDiagnostic(
  doc: Text,
  lineIndex0: number,
): Diagnostic {
  const line = doc.line(clamp(lineIndex0 + 1, 1, doc.lines));
  return {
    from: line.from,
    to: line.to,
    severity: "warning",
    message: t("diagnostics.themeVariablesRequiresBase"),
  };
}

function quoteWarningDiagnostic(
  doc: Text,
  lineIndex0: number,
  kind: FrontmatterQuoteIssueKind,
): Diagnostic {
  const line = doc.line(clamp(lineIndex0 + 1, 1, doc.lines));
  return {
    from: line.from,
    to: line.to,
    severity: "warning",
    message: t(
      kind === "quote-color"
        ? "diagnostics.frontmatterQuoteColor"
        : "diagnostics.frontmatterUnbalancedQuote",
    ),
  };
}

const LINT_DELAY_MS = 500;

type ThemeSourceGetter = () => "obsidian" | "frontmatter";

function themeIgnoredDiagnostic(
  doc: Text,
  lineIndex0: number,
): Diagnostic {
  const line = doc.line(clamp(lineIndex0 + 1, 1, doc.lines));
  return {
    from: line.from,
    to: line.to,
    severity: "info",
    message: t("diagnostics.frontmatterThemeIgnored"),
  };
}

/** Whole-document linter for `.mmd` views. */
export function mermaidDocumentLinter(getThemeSource?: ThemeSourceGetter) {
  return linter(
    async (view): Promise<Diagnostic[]> => {
      const doc = view.state.doc;
      const code = doc.toString();
      if (!code.trim()) return [];

      const diagnostics: Diagnostic[] = [];

      const themeMisuse = findThemeVariablesMisuse(
        (index) => doc.line(index + 1).text,
        doc.lines - 1,
      );
      if (themeMisuse) {
        diagnostics.push(themeWarningDiagnostic(doc, themeMisuse.line));
      }

      for (const issue of findValueQuoteIssues(
        (index) => doc.line(index + 1).text,
        doc.lines - 1,
      )) {
        diagnostics.push(quoteWarningDiagnostic(doc, issue.line, issue.kind));
      }

      if ((getThemeSource?.() ?? "obsidian") === "obsidian") {
        const themeAssignment = findThemeAssignment(
          (index) => doc.line(index + 1).text,
          doc.lines - 1,
        );
        if (themeAssignment) {
          diagnostics.push(
            themeIgnoredDiagnostic(doc, themeAssignment.line),
          );
        }
      }

      const failure = await parseWithError(code);
      if (failure) {
        diagnostics.push(lineDiagnostic(doc, failure.line ?? 1, failure.message));
      }

      return diagnostics;
    },
    { delay: LINT_DELAY_MS },
  );
}

/** Scoped linter for `mermaid` fences inside Markdown notes. */
export function mermaidFenceLinter(getThemeSource?: ThemeSourceGetter) {
  return linter(
    async (view): Promise<Diagnostic[]> => {
      const doc = view.state.doc;
      const diagnostics: Diagnostic[] = [];

      for (const fence of getMermaidFences(doc)) {
        if (fence.contentStartLine > fence.contentEndLine) continue;

        const codeLines: string[] = [];
        for (let lineNo = fence.contentStartLine + 1; lineNo <= fence.contentEndLine + 1; lineNo++) {
          codeLines.push(stripQuotePrefix(doc.line(lineNo).text, fence.quoteDepth).rest);
        }

        const themeMisuse = findThemeVariablesMisuse(
          (index) => codeLines[index] ?? "",
          codeLines.length - 1,
        );
        if (themeMisuse) {
          diagnostics.push(themeWarningDiagnostic(doc, fence.contentStartLine + themeMisuse.line + 1));
        }

        for (const issue of findValueQuoteIssues(
          (index) => codeLines[index] ?? "",
          codeLines.length - 1,
        )) {
          diagnostics.push(
            quoteWarningDiagnostic(doc, fence.contentStartLine + issue.line + 1, issue.kind),
          );
        }

        if ((getThemeSource?.() ?? "obsidian") === "obsidian") {
          const themeAssignment = findThemeAssignment(
            (index) => codeLines[index] ?? "",
            codeLines.length - 1,
          );
          if (themeAssignment) {
            diagnostics.push(
              themeIgnoredDiagnostic(
                doc,
                fence.contentStartLine + themeAssignment.line + 1,
              ),
            );
          }
        }

        const code = codeLines.join("\n");
        if (!code.trim()) continue;

        const failure = await parseWithError(code);
        if (!failure) continue;

        const lineOffset = clamp(
          (failure.line ?? 1) - 1,
          0,
          fence.contentEndLine - fence.contentStartLine,
        );
        const target = doc.line(fence.contentStartLine + 1 + lineOffset);
        diagnostics.push({
          from: target.from,
          to: target.to,
          severity: "error",
          message: failure.message,
        });
      }

      return diagnostics;
    },
    { delay: LINT_DELAY_MS },
  );
}
