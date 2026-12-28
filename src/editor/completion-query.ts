import type { DiagramType } from "../analysis/diagram-type";
import { configKeyName, configValueName } from "../analysis/config-names";
import { keyOptionsFor, valueOptionsFor } from "../analysis/frontmatter";
import type { MermaidSymbol, SymbolKind } from "../analysis/symbols";
import {
  CONTEXT_PRIORITY,
  STYLE_COLOR_VALUES,
  STYLE_PROPERTIES,
  SYMBOL_PRIORITY,
  findStyleProperty,
  type CompletionCandidate,
  type StyleProperty,
} from "./completion-model";

export type CompletionQueryKind =
  | "style-property"
  | "style-value"
  | "init-key"
  | "init-value"
  | "direction"
  | "target";

export interface CompletionQuery {
  kind: CompletionQueryKind;
  query: string;
  /** Offset in the current line (or stripped fence line) where replacement starts. */
  fromOffset: number;
  diagramType: DiagramType | null;
  usedProperties?: string[];
  property?: StyleProperty;
  targetKinds?: SymbolKind[];
  initPath?: string[];
  initKey?: string;
  inQuote?: boolean;
}

export interface ResolveCompletionQueryInput {
  /** Text on the current fence line before the cursor (quote prefix stripped). */
  before: string;
  diagramType: DiagramType | null;
}

export interface BuildQueryCandidatesOptions {
  diagramType: DiagramType | null;
  symbols?: MermaidSymbol[];
  includeColorPicker?: boolean;
}

const DIRECTION_VALUES: Array<{ value: string; aliases: string }> = [
  { value: "TB", aliases: "top bottom 从上到下" },
  { value: "TD", aliases: "top down 从上到下" },
  { value: "BT", aliases: "bottom top 从下到上" },
  { value: "RL", aliases: "right left 从右到左" },
  { value: "LR", aliases: "left right 从左到右" },
];

const TARGET_KINDS: Partial<Record<DiagramType, SymbolKind[]>> = {
  flowchart: ["node", "subgraph"],
  sequence: ["participant"],
  class: ["class"],
  state: ["state"],
  er: ["entity"],
  block: ["node", "group"],
  architecture: ["service", "group"],
};

export function targetKindsFor(
  diagramType: DiagramType | null,
): SymbolKind[] | null {
  if (!diagramType) return ["node", "subgraph", "participant", "class", "state", "entity"];
  return TARGET_KINDS[diagramType] ?? null;
}

/** Queries that intentionally live inside comments/quotes/brackets and bypass the generic guard. */
export function isGuardExemptQuery(query: CompletionQuery): boolean {
  return (
    query.kind === "style-property" ||
    query.kind === "style-value" ||
    query.kind === "init-key" ||
    query.kind === "init-value"
  );
}

/* -------------------------------------------------------------------------- */
/* %%{init: ...}%%                                                            */
/* -------------------------------------------------------------------------- */

const INIT_PREFIX_RE = /^[ \t]*%%\s*\{\s*init\s*:\s*/;

type InitTokenType = "{" | "}" | "[" | "]" | ":" | "," | "string" | "word";

interface InitToken {
  type: InitTokenType;
  value?: string;
  start: number;
  end: number;
  unclosed?: boolean;
}

function tokenizeInit(source: string): InitToken[] {
  const tokens: InitToken[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source.charAt(i);
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "{" || ch === "}" || ch === "[" || ch === "]" || ch === ":" || ch === ",") {
      tokens.push({ type: ch, start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const start = i;
      const quote = ch;
      i++;
      let value = "";
      let closed = false;
      while (i < source.length) {
        const c = source.charAt(i);
        if (c === "\\" && i + 1 < source.length) {
          value += source.charAt(i + 1);
          i += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          i++;
          break;
        }
        value += c;
        i++;
      }
      tokens.push({
        type: "string",
        value,
        start,
        end: i,
        unclosed: !closed,
      });
      continue;
    }
    const start = i;
    while (i < source.length && !/[\s{}[\]:,"']/.test(source.charAt(i))) i++;
    if (i === start) {
      i++;
      continue;
    }
    tokens.push({ type: "word", value: source.slice(start, i), start, end: i });
  }
  return tokens;
}

interface InitFrame {
  type: "object" | "array";
  path: string[];
  expecting: "key" | "colon" | "value" | "afterValue";
  pendingKey?: string;
}

function resolveInitQuery(
  before: string,
  diagramType: DiagramType | null,
): CompletionQuery | null {
  const prefix = INIT_PREFIX_RE.exec(before);
  if (!prefix) return null;
  const base = prefix[0].length;
  const source = before.slice(base);
  const tokens = tokenizeInit(source);
  const frames: InitFrame[] = [];
  let index = 0;

  while (index < tokens.length) {
    const token = tokens[index];
    if (frames.length === 0) {
      if (token.type !== "{") return null;
      frames.push({ type: "object", path: [], expecting: "key" });
      index++;
      continue;
    }
    const frame = frames[frames.length - 1];
    if (frame.type === "object" && frame.expecting === "key") {
      if (token.type === "}") {
        frames.pop();
        index++;
        continue;
      }
      if (token.type === ",") {
        index++;
        continue;
      }
      if (token.type === "string" || token.type === "word") {
        if (token.type === "string" && token.unclosed) {
          return {
            kind: "init-key",
            query: token.value ?? "",
            fromOffset: base + token.start + 1,
            diagramType,
            initPath: frame.path.slice(),
            inQuote: true,
          };
        }
        frame.pendingKey = token.value ?? "";
        frame.expecting = "colon";
        index++;
        continue;
      }
      return null;
    }
    if (frame.expecting === "colon") {
      if (token.type === ":") {
        frame.expecting = "value";
        index++;
        continue;
      }
      return null;
    }
    if (frame.expecting === "value") {
      if (frame.type === "object" && !frame.pendingKey) return null;
      if (token.type === "{") {
        const childPath =
          frame.type === "object" && frame.pendingKey
            ? [...frame.path, frame.pendingKey]
            : frame.path;
        frame.expecting = "afterValue";
        frames.push({ type: "object", path: childPath, expecting: "key" });
        index++;
        continue;
      }
      if (token.type === "[") {
        const childPath =
          frame.type === "object" && frame.pendingKey
            ? [...frame.path, frame.pendingKey]
            : frame.path;
        frame.expecting = "afterValue";
        frames.push({ type: "array", path: childPath, expecting: "value" });
        index++;
        continue;
      }
      if (token.type === "string" || token.type === "word") {
        if (frame.type !== "object" || !frame.pendingKey) return null;
        if (token.type === "string" && token.unclosed) {
          return {
            kind: "init-value",
            query: token.value ?? "",
            fromOffset: base + token.start + 1,
            diagramType,
            initPath: frame.path.slice(),
            initKey: frame.pendingKey,
            inQuote: true,
          };
        }
        if (token.type === "word" && token.end === source.length) {
          return {
            kind: "init-value",
            query: token.value ?? "",
            fromOffset: base + token.start,
            diagramType,
            initPath: frame.path.slice(),
            initKey: frame.pendingKey,
            inQuote: false,
          };
        }
        frame.expecting = "afterValue";
        index++;
        continue;
      }
      return null;
    }
    if (frame.expecting === "afterValue") {
      if (token.type === ",") {
        frame.expecting = frame.type === "object" ? "key" : "value";
        if (frame.type === "object") frame.pendingKey = undefined;
        index++;
        continue;
      }
      if (token.type === "}" || token.type === "]") {
        frames.pop();
        index++;
        continue;
      }
      return null;
    }
  }

  if (frames.length === 0) return null;
  const frame = frames[frames.length - 1];
  if (frame.type === "object" && frame.expecting === "key") {
    return {
      kind: "init-key",
      query: "",
      fromOffset: base + source.length,
      diagramType,
      initPath: frame.path.slice(),
      inQuote: false,
    };
  }
  if (frame.type === "object" && frame.expecting === "value" && frame.pendingKey) {
    return {
      kind: "init-value",
      query: "",
      fromOffset: base + source.length,
      diagramType,
      initPath: frame.path.slice(),
      initKey: frame.pendingKey,
      inQuote: false,
    };
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* classDef / style / linkStyle                                               */
/* -------------------------------------------------------------------------- */

interface StyleSegment {
  text: string;
  start: number;
}

function splitStyleSegments(rest: string): StyleSegment[] {
  const segments: StyleSegment[] = [];
  let start = 0;
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < rest.length; i++) {
    const ch = rest.charAt(i);
    if (quote) {
      if (ch === quote && rest.charAt(i - 1) !== "\\") quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (ch === "," && depth === 0) {
      segments.push({ text: rest.slice(start, i), start });
      start = i + 1;
    }
  }
  segments.push({ text: rest.slice(start), start });
  return segments;
}

function resolveStyleQuery(
  before: string,
  diagramType: DiagramType | null,
): CompletionQuery | null {
  const match = /^[ \t]*(?:classDef|style|linkStyle)[ \t]+\S+[ \t]+(.*)$/i.exec(
    before,
  );
  if (!match) return null;
  const rest = match[1] ?? "";
  const restStart = before.length - rest.length;
  const segments = splitStyleSegments(rest);
  const last = segments[segments.length - 1];
  const usedProperties: string[] = [];
  for (const segment of segments.slice(0, -1)) {
    const prop = /^\s*([A-Za-z][\w-]*)\s*:/.exec(segment.text);
    if (prop?.[1]) usedProperties.push(`${prop[1].toLowerCase()}:`);
  }

  const leading = /^[ \t]*/.exec(last.text)?.[0].length ?? 0;
  const body = last.text.slice(leading);
  const bodyStart = restStart + last.start + leading;
  const colon = body.indexOf(":");
  if (colon < 0) {
    if (body !== "" && !/^[A-Za-z][\w-]*$/.test(body)) return null;
    return {
      kind: "style-property",
      query: body,
      fromOffset: bodyStart,
      diagramType,
      usedProperties,
    };
  }

  const propertyName = body.slice(0, colon).trim();
  if (!/^[A-Za-z][\w-]*$/.test(propertyName)) return null;
  const property = findStyleProperty(propertyName);
  if (!property) return null;
  const afterColon = body.slice(colon + 1);
  const valueLeading = /^[ \t]*/.exec(afterColon)?.[0].length ?? 0;
  const value = afterColon.slice(valueLeading);
  return {
    kind: "style-value",
    query: value,
    fromOffset: bodyStart + colon + 1 + valueLeading,
    diagramType,
    usedProperties,
    property,
  };
}

/* -------------------------------------------------------------------------- */
/* direction / note / activate / arrows                                       */
/* -------------------------------------------------------------------------- */

const ARROW_TAIL_RE = new RegExp(
  "(?:" +
    [
    "-->",
    "->>",
    "---",
    "-\\.->",
    "==>",
    "<-->",
    "<--",
    "--x",
    "--o",
    "<\\|--",
    "--\\|>",
    "\\*--",
    "--\\*",
    "o--",
    "<\\.\\.",
    "\\.\\.\\|>",
    "\\.\\.>",
    "->",
    "--",
    "\\.\\.",
    "==",
    "(?:[|{}o]+)(?:--|\\.\\.)(?:[|{}o]+)",
    ].join("|") +
    ")(?:\\|[^|]*\\|)?[ \\t]*$",
);

function wordSuffix(before: string): { query: string; fromOffset: number } {
  const match = /([A-Za-z_][\w-]*)$/.exec(before);
  if (!match) return { query: "", fromOffset: before.length };
  return {
    query: match[1] ?? "",
    fromOffset: before.length - (match[1]?.length ?? 0),
  };
}

function resolveTargetQuery(
  before: string,
  diagramType: DiagramType | null,
): CompletionQuery | null {
  const targetKinds = targetKindsFor(diagramType);
  if (!targetKinds) return null;

  const note = /^[ \t]*note[ \t]+(?:over|left[ \t]+of|right[ \t]+of)(?:[ \t]+([^:]*))?$/i.exec(
    before,
  );
  if (note) {
    const targets = note[1] ?? "";
    if (!/^[A-Za-z0-9_,\- \t]*$/.test(targets)) return null;
    const tail = wordSuffix(targets);
    if (tail.query === "" && !/[ \t]$/.test(before)) {
      return null;
    }
    return {
      kind: "target",
      query: tail.query,
      fromOffset:
        tail.query.length > 0 ? before.length - tail.query.length : before.length,
      diagramType,
      targetKinds,
    };
  }

  if (diagramType === null || diagramType === "sequence") {
    const activation =
      /^[ \t]*(?:activate|deactivate)(?:[ \t]+([A-Za-z_][\w-]*)?[ \t]*)?$/.exec(
        before,
      );
    if (activation) {
      const text = before.trim();
      // Without a trailing space the word itself is still being typed; let
      // the ordinary keyword completion offer it. Once a space follows,
      // show participants even before the first character is typed.
      if (
        (text === "activate" || text === "deactivate") &&
        !/[ \t]$/.test(before)
      ) {
        return null;
      }
      const query = activation[1] ?? "";
      return {
        kind: "target",
        query,
        fromOffset: before.length - query.length,
        diagramType,
        targetKinds: ["participant"],
      };
    }
  }

  const word = wordSuffix(before);
  const prefix = before.slice(0, word.fromOffset);
  const architecturePort =
    diagramType === "architecture" &&
    /(?:^|[ \t])[^\s:]+:[LRTB](?:\[[^\]]*\])?[ \t]+--[ \t]+[LRTB]:[ \t]*$/.test(
      prefix,
    );
  if (!architecturePort && !ARROW_TAIL_RE.test(prefix)) return null;
  if (word.query === "" && !/[ \t]$/.test(before)) return null;
  return {
    kind: "target",
    query: word.query,
    fromOffset: word.fromOffset,
    diagramType,
    targetKinds,
  };
}

/**
 * Recognizes the small grammar contexts that need dedicated candidates.
 * Returns null for ordinary keyword/symbol/template completion.
 */
export function resolveCompletionQuery(
  input: ResolveCompletionQueryInput,
): CompletionQuery | null {
  const { before, diagramType } = input;

  const init = resolveInitQuery(before, diagramType);
  if (init) return init;

  const style = resolveStyleQuery(before, diagramType);
  if (style) return style;

  const direction = /^[ \t]*direction[ \t]+([A-Za-z-]*)$/.exec(before);
  if (direction) {
    return {
      kind: "direction",
      query: direction[1] ?? "",
      fromOffset: before.length - (direction[1]?.length ?? 0),
      diagramType,
    };
  }

  return resolveTargetQuery(before, diagramType);
}

/* -------------------------------------------------------------------------- */
/* Candidate builders                                                         */
/* -------------------------------------------------------------------------- */

function configMatchText(key: string): string {
  const en = configKeyName(key, "en");
  const zh = configKeyName(key, "zh-cn");
  return [key, en, zh].filter(Boolean).join(" ");
}

function valueMatchText(value: string): string {
  const en = configValueName(value, "en");
  const zh = configValueName(value, "zh-cn");
  const alias = STYLE_COLOR_VALUES.find((color) => color.value === value)?.aliases;
  return [value, en, zh, alias].filter(Boolean).join(" ");
}

export function buildStyleValueCandidates(
  property: StyleProperty,
  includeColorPicker: boolean,
): CompletionCandidate[] {
  const values: Array<{ value: string; aliases?: string }> = property.color
    ? STYLE_COLOR_VALUES
    : (property.values ?? []).map((value) => ({ value }));
  const candidates: CompletionCandidate[] = values.map((entry, index) => ({
    label: entry.value,
    insert: entry.value,
    kind: "value",
    group: "style-value",
    priority: CONTEXT_PRIORITY,
    order: index,
    matchText: [entry.value, entry.aliases].filter(Boolean).join(" "),
    styleProperty: property,
  }));
  if (property.color && includeColorPicker) {
    candidates.push({
      label: "color-picker",
      insert: "",
      kind: "value",
      group: "color-picker",
      action: "color-picker",
      priority: CONTEXT_PRIORITY,
      order: candidates.length,
      matchText:
        "color picker more colors custom color 取色器 更多颜色 自定义颜色 调色板",
      styleProperty: property,
    });
  }
  return candidates;
}

export function buildQueryCandidates(
  query: CompletionQuery,
  options: BuildQueryCandidatesOptions,
): CompletionCandidate[] {
  const { symbols = [], includeColorPicker = false } = options;

  switch (query.kind) {
    case "style-property": {
      const used = new Set(query.usedProperties ?? []);
      return STYLE_PROPERTIES.filter((property) => !used.has(property.name)).map(
        (property, index) => ({
          label: property.name,
          insert: property.name,
          kind: "property",
          group: "style-property",
          action: "style-property",
          priority: CONTEXT_PRIORITY,
          order: index,
          matchText: [
            property.name.replace(/:$/, ""),
            property.aliases?.join(" "),
          ]
            .filter(Boolean)
            .join(" "),
          styleProperty: property,
        }),
      );
    }
    case "style-value":
      return query.property
        ? buildStyleValueCandidates(query.property, includeColorPicker)
        : [];
    case "direction":
      return DIRECTION_VALUES.map((entry, index) => ({
        label: entry.value,
        insert: entry.value,
        kind: "direction",
        group: "direction",
        priority: CONTEXT_PRIORITY,
        order: index,
        matchText: `${entry.value} ${entry.aliases}`,
      }));
    case "init-key": {
      const path = query.initPath ?? [];
      const parent = path.length > 0 ? path[path.length - 1] : "config";
      return keyOptionsFor(parent).map((key, index) => ({
        label: key,
        insert: query.inQuote ? key : `${key}: `,
        name: configKeyName(key, "zh-cn") ?? configKeyName(key, "en"),
        kind: "property",
        group: "init-key",
        priority: CONTEXT_PRIORITY,
        order: index,
        matchText: configMatchText(key),
        configKey: key,
      }));
    }
    case "init-value": {
      const key = query.initKey ?? "";
      return valueOptionsFor(key).map((value, index) => ({
        label: value,
        insert: value,
        name: configValueName(value, "zh-cn") ?? configValueName(value, "en"),
        kind: "value",
        group: "init-value",
        priority: CONTEXT_PRIORITY,
        order: index,
        matchText: valueMatchText(value),
        configValue: value,
      }));
    }
    case "target": {
      const kinds = new Set(query.targetKinds ?? []);
      const seen = new Set<string>();
      const candidates: CompletionCandidate[] = [];
      symbols.forEach((symbol, index) => {
        if (symbol.kind === "member" || !kinds.has(symbol.kind)) return;
        if (seen.has(symbol.name)) return;
        seen.add(symbol.name);
        candidates.push({
          label: symbol.name,
          insert: symbol.name,
          name: symbol.label,
          kind: "symbol",
          priority: SYMBOL_PRIORITY[symbol.kind] ?? 20,
          order: index,
          matchText: symbol.label
            ? `${symbol.name} ${symbol.label}`
            : symbol.name,
          symbol,
        });
      });
      return candidates;
    }
    default:
      return [];
  }
}
