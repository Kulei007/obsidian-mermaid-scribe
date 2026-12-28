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
  "themeCSS",
  "fontFamily",
  "fontSize",
  "darkMode",
  "flowchart",
  "sequence",
  "gantt",
  "class",
  "state",
  "er",
  "pie",
  "mindmap",
  "timeline",
  "gitGraph",
  "journey",
  "quadrantChart",
  "xyChart",
  "sankey",
  "treemap",
  "radar",
  "block",
  "architecture",
];

const THEME_VARIABLE_KEYS = [
  "primaryColor",
  "primaryTextColor",
  "primaryBorderColor",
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
  "textColor",
  "lineColor",
  "arrowheadColor",
  "clusterTextColor",
  "cScale0",
  "cScale1",
  "cScale2",
  "cScaleLabel0",
  "cScaleLabel1",
  "cScaleLabel2",
  "git0",
  "git1",
  "gitBranchLabel0",
  "gitBranchLabel1",
  "commitLabelColor",
  "commitLabelBackground",
  "sectionBkgColor",
  "altSectionBkgColor",
  "taskBkgColor",
  "taskTextColor",
  "taskTextOutsideColor",
  "gridColor",
  "critBorderColor",
  "critBkgColor",
  "todayLineColor",
  "pieTitleTextSize",
  "pieSectionTextSize",
  "pieLegendTextSize",
  "pieStrokeColor",
  "pieOuterStrokeColor",
  "quadrant1Fill",
  "quadrant2Fill",
  "quadrant3Fill",
  "quadrant4Fill",
  "quadrant1TextFill",
  "quadrant2TextFill",
  "quadrant3TextFill",
  "quadrant4TextFill",
  "quadrantPointFill",
  "quadrantPointTextFill",
];

const CONFIG_SECTION_CHILDREN: Record<string, string[]> = {
  flowchart: [
    "curve",
    "htmlLabels",
    "nodeSpacing",
    "rankSpacing",
    "diagramPadding",
    "padding",
    "useMaxWidth",
    "defaultRenderer",
    "wrappingWidth",
    "titleTopMargin",
    "arrowMarkerAbsolute",
    "rankDirection",
    "subGraphTitleMargin",
  ],
  sequence: [
    "diagramMarginX",
    "diagramMarginY",
    "actorMargin",
    "width",
    "height",
    "boxMargin",
    "boxTextMargin",
    "noteMargin",
    "messageMargin",
    "mirrorActors",
    "bottomMarginAdj",
    "rightAngles",
    "useMaxWidth",
    "showSequenceNumbers",
    "wrap",
    "actorFontSize",
    "actorFontFamily",
    "noteFontSize",
    "noteFontFamily",
    "messageFontSize",
    "messageFontFamily",
  ],
  gantt: [
    "titleTopMargin",
    "barHeight",
    "barGap",
    "topPadding",
    "leftPadding",
    "gridLineStartPadding",
    "fontSize",
    "sectionFontSize",
    "numberSectionStyles",
    "useMaxWidth",
    "axisFormat",
    "tickInterval",
    "weekday",
    "fontFamily",
  ],
  class: ["hideEmptyMembersBox", "useMaxWidth"],
  state: [
    "dividerMargin",
    "sizeUnit",
    "padding",
    "textHeight",
    "titleShift",
    "noteMargin",
    "forkWidth",
    "forkHeight",
    "miniPadding",
    "fontSizeFactor",
    "fontSize",
    "useMaxWidth",
  ],
  er: [
    "layoutDirection",
    "minEntityWidth",
    "minEntityHeight",
    "entityPadding",
    "stroke",
    "fill",
    "fontSize",
    "useMaxWidth",
  ],
  pie: ["useMaxWidth", "textPosition", "donutHole", "highlightSlice"],
  mindmap: ["padding", "useMaxWidth"],
  timeline: ["padding", "useMaxWidth", "disableMulticolor"],
  gitGraph: [
    "useMaxWidth",
    "rotateCommitLabel",
    "showCommitLabel",
    "mainBranchName",
    "mainBranchOrder",
  ],
  journey: [
    "diagramMarginX",
    "diagramMarginY",
    "leftMargin",
    "width",
    "height",
    "boxMargin",
    "boxTextMargin",
    "noteMargin",
    "messageMargin",
    "useMaxWidth",
    "taskFontSize",
    "taskMargin",
    "lineColor",
    "textPlacement",
  ],
  quadrantChart: [
    "chartWidth",
    "chartHeight",
    "marginX",
    "marginY",
    "xAxisLabelFontSize",
    "yAxisLabelFontSize",
    "quadrantLabelFontSize",
    "quadrantTextTopPadding",
    "pointTextPadding",
    "pointLabelFontSize",
    "pointRadius",
    "quadrantInternalBorderStrokeWidth",
    "quadrantExternalBorderStrokeWidth",
    "useMaxWidth",
  ],
  xyChart: [
    "width",
    "height",
    "useMaxWidth",
    "xAxis",
    "yAxis",
    "chartOrientation",
    "plotReservedSpacePercent",
    "titleFontSize",
    "titleFontFamily",
  ],
  sankey: [
    "width",
    "height",
    "useMaxWidth",
    "nodeAlignment",
    "nodeWidth",
    "nodePadding",
    "linkColor",
    "showValues",
    "labelPosition",
    "prefix",
  ],
  treemap: [
    "useMaxWidth",
    "padding",
    "diagramPadding",
    "showValues",
    "nodeWidth",
    "nodeHeight",
  ],
  radar: [
    "width",
    "height",
    "useMaxWidth",
    "axisScaleFactor",
    "axisLabelFactor",
    "curveTension",
  ],
  block: ["padding", "useMaxWidth"],
  architecture: [
    "useMaxWidth",
    "padding",
    "iconSize",
    "fontSize",
    "randomSeed",
  ],
};

const VALUE_OPTIONS: Record<string, string[]> = {
  theme: ["default", "forest", "dark", "neutral", "base"],
  look: ["classic", "handDrawn"],
  layout: ["dagre", "elk"],
  darkMode: ["true", "false"],
  curve: [
    "basis",
    "bumpX",
    "bumpY",
    "cardinal",
    "catmullRom",
    "linear",
    "monotoneX",
    "monotoneY",
    "natural",
    "step",
    "stepAfter",
    "stepBefore",
  ],
  direction: ["TB", "TD", "BT", "RL", "LR"],
  rankDirection: ["TB", "TD", "BT", "RL", "LR"],
  layoutDirection: ["TB", "BT", "RL", "LR"],
  defaultRenderer: ["dagre", "elk"],
  htmlLabels: ["true", "false"],
  useMaxWidth: ["true", "false"],
  arrowMarkerAbsolute: ["true", "false"],
  mirrorActors: ["true", "false"],
  rightAngles: ["true", "false"],
  wrap: ["true", "false"],
  showSequenceNumbers: ["true", "false"],
  rotateCommitLabel: ["true", "false"],
  showCommitLabel: ["true", "false"],
  disableMulticolor: ["true", "false"],
  showValues: ["true", "false"],
  // Pie slice label position is a numeric radius from the center (0–1).
  textPosition: ["0", "0.25", "0.5", "0.75", "1"],
  nodeAlignment: ["justify", "center", "left", "right"],
  labelPosition: ["left", "right"],
  chartOrientation: ["vertical", "horizontal"],
  textPlacement: ["top", "bottom", "middle"],
};

/** Raw color suggestions shared by frontmatter, init directives and styles. */
export const COLOR_VALUE_OPTIONS = [
  "#DAE8FC",
  "#D5E8D4",
  "#FFE6CC",
  "#F8CECC",
  "#E1D5E7",
  "#FFF2CC",
  "#FFFFFF",
  "#333333",
  "#ff0000",
  "#00aa00",
  "#0000ff",
  "transparent",
];

const COLOR_THEME_KEYS = new Set(
  THEME_VARIABLE_KEYS.filter((key) =>
    /color|colour|background|bkg|border|fill|stroke|line|^git[01]$|^cScale\d+$/i.test(
      key,
    ),
  ),
);

/** Whether a theme variable is a color (and therefore offers swatches). */
export function isColorConfigKey(key: string): boolean {
  return COLOR_THEME_KEYS.has(key);
}

export function keyOptionsFor(parentKey: string | null): string[] {
  if (parentKey === null) return ["title", "config"];
  if (parentKey === "config") return [...CONFIG_SECTION_KEYS];
  if (parentKey === "themeVariables") return [...THEME_VARIABLE_KEYS];
  const children = CONFIG_SECTION_CHILDREN[parentKey];
  if (children) return [...children];
  return [];
}

export function valueOptionsFor(key: string): string[] {
  const configured = VALUE_OPTIONS[key];
  if (configured) return configured;
  if (isColorConfigKey(key)) return [...COLOR_VALUE_OPTIONS];
  return [];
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
  // Numeric values such as pie.textPosition (0.75) may contain a decimal
  // point, so accept it as part of a plain value prefix.
  const keyValue = /^(\s*)([\w-]+)\s*:\s*(["']?[#\w.-]*)$/.exec(before);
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
}

/**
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
    parsed = parseYamlSubset(body);
  } catch {
    return { hasBlock: true, config: null };
  }

  const config = parsed.config;
  if (config && typeof config === "object" && !Array.isArray(config)) {
    return { hasBlock: true, config: config as Record<string, unknown> };
  }
  return { hasBlock: true, config: null };
}
