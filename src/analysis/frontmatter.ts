import { parseYamlSubset } from "./yaml-lite";

export interface FrontmatterBlock {
  /** 0-based line index of the opening `---` marker. */
  start: number;
  /** 0-based line index of the closing `---` marker; null while unclosed. */
  end: number | null;
}

export type GetLine = (line: number) => string;

/** Leading `--- ... ---` YAML block at the top of a mermaid diagram. */
export function findFrontmatterBlock(
  getLine: GetLine,
  lastLine: number,
): FrontmatterBlock | null {
  let first = 0;
  while (first <= lastLine && getLine(first).trim() === "") first++;
  if (first > lastLine || getLine(first).trim() !== "---") return null;

  for (let i = first + 1; i <= lastLine; i++) {
    if (getLine(i).trim() === "---") return { start: first, end: i };
  }
  return { start: first, end: null };
}

/** 0-based line of the first diagram header line after the frontmatter. */
export function firstHeaderLineAfterFrontmatter(
  getLine: GetLine,
  lastLine: number,
): number {
  const block = findFrontmatterBlock(getLine, lastLine);
  const from = block ? (block.end === null ? lastLine + 1 : block.end + 1) : 0;
  for (let i = from; i <= lastLine; i++) {
    if (getLine(i).trim() !== "") return i;
  }
  return -1;
}

const CONFIG_SECTION_KEYS = [
  "theme",
  "look",
  "layout",
  "themeVariables",
  "flowchart",
  "sequence",
  "gantt",
  "pie",
  "mindmap",
  "timeline",
  "gitGraph",
  "journey",
  "quadrantChart",
];

const THEME_VARIABLE_KEYS = [
  "primaryColor",
  "primaryTextColor",
  "primaryBorderColor",
  "lineColor",
  "secondaryColor",
  "tertiaryColor",
  "background",
  "mainBkg",
  "nodeBorder",
  "nodeTextColor",
  "clusterBkg",
  "clusterBorder",
  "defaultLinkColor",
  "titleColor",
  "edgeLabelBackground",
  "fontFamily",
  "fontSize",
  "signalColor",
  "signalTextColor",
  "actorBkg",
  "actorBorder",
  "actorTextColor",
  "actorLineColor",
  "noteBkgColor",
  "noteBorderColor",
  "noteTextColor",
  "activationBkgColor",
  "activationBorderColor",
  "labelBoxBkgColor",
  "labelBoxBorderColor",
  "labelTextColor",
  "loopTextColor",
  "sequenceNumberColor",
];

const VALUE_OPTIONS: Record<string, string[]> = {
  theme: ["default", "forest", "dark", "neutral", "base"],
  look: ["classic", "handDrawn"],
  layout: ["dagre", "elk"],
};

export function keyOptionsFor(parentKey: string | null): string[] {
  if (parentKey === null) return ["title", "config"];
  if (parentKey === "config") return [...CONFIG_SECTION_KEYS];
  if (parentKey === "themeVariables") return [...THEME_VARIABLE_KEYS];
  return [];
}

export function valueOptionsFor(key: string): string[] {
  return VALUE_OPTIONS[key] ?? [];
}

export interface FrontmatterCompletion {
  kind: "keys" | "values";
  /** For keys: the enclosing section key (null at the top level). */
  parentKey: string | null;
  /** For values: the key whose value is being completed. */
  key: string;
  /** Typed prefix of the value (empty right after `key: `). */
  partial: string;
}

function indentOf(text: string): number {
  return text.match(/^[ \t]*/)?.[0].length ?? 0;
}

function parentKeyBefore(
  getLine: GetLine,
  block: FrontmatterBlock,
  line: number,
  indent: number,
): string | null {
  for (let i = line - 1; i > block.start; i--) {
    const previous = getLine(i);
    if (previous.trim() === "") continue;
    if (indentOf(previous) < indent) {
      return /^\s*([\w-]+)\s*:/.exec(previous)?.[1] ?? null;
    }
  }
  return null;
}

/** Completion state when the cursor sits inside the frontmatter block. */
export function getFrontmatterCompletion(
  getLine: GetLine,
  lastLine: number,
  line: number,
  ch: number,
): FrontmatterCompletion | null {
  const block = findFrontmatterBlock(getLine, lastLine);
  if (!block) return null;
  if (line <= block.start) return null;
  if (block.end !== null && line >= block.end) return null;

  const before = getLine(line).slice(0, ch);
  const keyValue = /^(\s*)([\w-]+)\s*:\s*([\w-]*)$/.exec(before);
  if (keyValue) {
    return {
      kind: "values",
      parentKey: parentKeyBefore(getLine, block, line, keyValue[1].length),
      key: keyValue[2],
      partial: keyValue[3],
    };
  }

  // Cursor already sits in a value that is not a plain word (quoted string,
  // hex color, …): no completion at all.
  if (/^\s*[\w-]+\s*:/.test(before)) return null;

  return {
    kind: "keys",
    parentKey: parentKeyBefore(getLine, block, line, indentOf(before)),
    key: "",
    partial: "",
  };
}

export const FRONTMATTER_SNIPPET = [
  "---",
  "config:",
  "  theme: default",
  "---",
].join("\n");

export interface ThemeVariablesMisuse {
  /** 0-based line of the `theme:` value, or of `themeVariables:` when unset. */
  line: number;
}/**
 * mermaid only applies `themeVariables` when `theme` is `base`; any other
 * theme ignores them. Returns the line to flag, or null when it is fine.
 */
export function findThemeVariablesMisuse(
  getLine: GetLine,
  lastLine: number,
): ThemeVariablesMisuse | null {
  const block = findFrontmatterBlock(getLine, lastLine);
  if (!block) return null;

  const end = block.end ?? lastLine;
  let themeLine = -1;
  let themeValue: string | null = null;
  let variablesLine = -1;

  for (let i = block.start + 1; i < end; i++) {
    const text = getLine(i);
    const theme = /^\s*theme\s*:\s*["']?([\w-]+)["']?\s*$/.exec(text);
    if (theme && themeLine < 0) {
      themeLine = i;
      themeValue = theme[1].toLowerCase();
    }
    if (variablesLine < 0 && /^\s*themeVariables\s*:\s*$/.test(text)) {
      variablesLine = i;
    }
  }

  if (variablesLine < 0) return null;
  if (themeValue === "base") return null;

  return { line: themeLine >= 0 ? themeLine : variablesLine };
}

export type FrontmatterQuoteIssueKind = "quote-color" | "unbalanced-quote";

export interface FrontmatterQuoteIssue {
  line: number;
  kind: FrontmatterQuoteIssueKind;
}

const KEY_VALUE_LINE_RE = /^\s*[\w-]+\s*:\s*(.+)$/;

/**
 * YAML treats `#` as a comment start, so color values like `lineColor: #fff`
 * silently lose their value; they must be quoted. Also reports values that
 * open a quote without ever closing it.
 */
export function findValueQuoteIssues(
  getLine: GetLine,
  lastLine: number,
): FrontmatterQuoteIssue[] {
  const block = findFrontmatterBlock(getLine, lastLine);
  if (!block) return [];

  const end = block.end ?? lastLine;
  const issues: FrontmatterQuoteIssue[] = [];

  for (let i = block.start + 1; i < end; i++) {
    const match = KEY_VALUE_LINE_RE.exec(getLine(i));
    if (!match) continue;

    const raw = match[1].trim();
    if (!raw) continue;

    const first = raw.charAt(0);
    if (first === '"' || first === "'") {
      if (!raw.slice(1).includes(first)) {
        issues.push({ line: i, kind: "unbalanced-quote" });
      }
      continue;
    }

    if (first === "#") {
      issues.push({ line: i, kind: "quote-color" });
    }
  }

  return issues;
}

/** 0-based line of a `theme:` assignment inside the block, if any. */
export function findThemeAssignment(
  getLine: GetLine,
  lastLine: number,
): { line: number } | null {
  const block = findFrontmatterBlock(getLine, lastLine);
  if (!block) return null;

  const end = block.end ?? lastLine;
  for (let i = block.start + 1; i < end; i++) {
    if (/^\s*theme\s*:/.test(getLine(i))) return { line: i };
  }
  return null;
}

export interface ExtractedFrontmatterConfig {
  hasBlock: boolean;
  config: Record<string, unknown> | null;
}

/** Parses the frontmatter block and returns its `config` mapping. */
export function extractFrontmatterConfig(code: string): ExtractedFrontmatterConfig {
  const lines = code.split("\n");
  const getLine = (index: number) => lines[index] ?? "";
  const block = findFrontmatterBlock(getLine, lines.length - 1);
  if (!block) return { hasBlock: false, config: null };

  const end = block.end ?? lines.length - 1;
  const body = lines.slice(block.start + 1, end).join("\n");
  let parsed: Record<string, unknown>;
  try {
    parsed = parseYamlSubset(body) as Record<string, unknown>;
  } catch {
    return { hasBlock: true, config: null };
  }

  const config = parsed.config;
  if (config && typeof config === "object" && !Array.isArray(config)) {
    return { hasBlock: true, config: config as Record<string, unknown> };
  }
  return { hasBlock: true, config: null };
}
