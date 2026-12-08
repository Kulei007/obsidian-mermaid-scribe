import { firstHeaderLineAfterFrontmatter } from "./frontmatter";

export type SymbolKind =
  | "node"
  | "subgraph"
  | "participant"
  | "class"
  | "member"
  | "entity"
  | "state";

export interface MermaidSymbol {
  name: string;
  kind: SymbolKind;
  /** 1-based line of the first occurrence within the parsed text. */
  line: number;
  label?: string;
  container?: string;
}

function classifyHeader(code: string): string {
  const lines = code.split("\n");
  const index = firstHeaderLineAfterFrontmatter(
    (line) => lines[line] ?? "",
    lines.length - 1,
  );
  if (index < 0) return "generic";

  const normalized = lines[index].trim().toLowerCase();
  if (normalized.startsWith("flowchart") || normalized.startsWith("graph")) {
    return "flowchart";
  }
  if (normalized.startsWith("sequencediagram")) return "sequence";
  if (normalized.startsWith("classdiagram")) return "class";
  if (normalized.startsWith("erdiagram")) return "er";
  if (normalized.startsWith("statediagram")) return "state";
  return "generic";
}

function addSymbol(map: Map<string, MermaidSymbol>, symbol: MermaidSymbol): void {
  const key =
    symbol.kind === "member"
      ? `member:${symbol.container ?? ""}:${symbol.name}`
      : symbol.name;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, symbol);
    return;
  }
  if (!existing.label && symbol.label) existing.label = symbol.label;
}

const FLOWCHART_KEYWORDS = new Set([
  "direction",
  "td",
  "tb",
  "bt",
  "rl",
  "lr",
  "subgraph",
  "end",
  "style",
  "classdef",
  "class",
  "linkstyle",
  "click",
  "acctitle",
  "accdescr",
]);

const FLOWCHART_SHAPE_RE =
  /([A-Za-z_][\w-]*)\s*(\(\(.*?\)\)|\(\[.*?\]\)|\[\[.*?\]\]|\[\(.*?\)\]|\{\{.*?\}\}|\[.*?\]|\(.*?\)|\{.*?\}|>.*?\])/g;

const FLOWCHART_ARROW_SPLIT_RE =
  /-->>|---|-.->|==>|-->|--x|--o|<-->|<--|~~~|\|[^|]*\|/;

function extractFlowchart(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "");
    if (!line.trim()) return;

    const subgraph = /^\s*subgraph\s+(.+)$/.exec(line);
    if (subgraph) {
      let name = subgraph[1].trim();
      if (name.startsWith('"') && name.endsWith('"')) {
        name = name.slice(1, -1);
      }
      const identifier = /^([\w-]+)/.exec(name);
      if (identifier) {
        addSymbol(symbols, { name: identifier[1], kind: "subgraph", line: lineNo });
      }
      return;
    }

    for (const match of line.matchAll(FLOWCHART_SHAPE_RE)) {
      addSymbol(symbols, { name: match[1], kind: "node", line: lineNo });
    }

    const simplified = line.replace(FLOWCHART_SHAPE_RE, "$1");
    const parts = simplified.split(FLOWCHART_ARROW_SPLIT_RE);
    if (parts.length > 1) {
      for (const part of parts) {
        const identifier = /^\s*([A-Za-z_][\w-]*)/.exec(part);
        if (!identifier) continue;
        const name = identifier[1];
        if (FLOWCHART_KEYWORDS.has(name.toLowerCase())) continue;
        addSymbol(symbols, { name, kind: "node", line: lineNo });
      }
    }
  });
}

const PARTICIPANT_RE = /^\s*(?:participant|actor)\s+([\w-]+)(?:\s+as\s+(.+?))?\s*$/;
const MESSAGE_RE =
  /([\w-]+)\s*(?:-->>|->>|-->|->|--x|-x|--\)|-\))[\+\-]?\s*([\w-]+)\s*:/g;

function extractSequence(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "");

    const participant = PARTICIPANT_RE.exec(line);
    if (participant) {
      addSymbol(symbols, {
        name: participant[1],
        kind: "participant",
        line: lineNo,
        label: participant[2]?.trim(),
      });
      return;
    }

    for (const message of line.matchAll(MESSAGE_RE)) {
      addSymbol(symbols, { name: message[1], kind: "participant", line: lineNo });
      addSymbol(symbols, { name: message[2], kind: "participant", line: lineNo });
    }
  });
}

const CLASS_RELATION_RE =
  /([\w-]+)\s*(<\|--|--\|>|\*--|--\*|o--|--o|<\.\.|\.\.>|-->|<--)\s*([\w-]+)/g;

function extractClass(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  let currentClass: string | null = null;

  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "");
    if (!line.trim()) return;

    const blockOpen = /^\s*class\s+([\w-]+)\s*\{\s*$/.exec(line);
    if (blockOpen) {
      currentClass = blockOpen[1];
      addSymbol(symbols, { name: currentClass, kind: "class", line: lineNo });
      return;
    }

    if (currentClass) {
      if (/^\s*\}\s*$/.test(line)) {
        currentClass = null;
        return;
      }
      const member = /^\s*[+\-#~]\s*(.+?)\s*$/.exec(line);
      if (member) {
        addSymbol(symbols, {
          name: member[1],
          kind: "member",
          line: lineNo,
          container: currentClass,
        });
      }
      return;
    }

    const declaration = /^\s*class\s+([\w-]+)\s*$/.exec(line);
    if (declaration) {
      addSymbol(symbols, { name: declaration[1], kind: "class", line: lineNo });
    }

    for (const relation of line.matchAll(CLASS_RELATION_RE)) {
      addSymbol(symbols, { name: relation[1], kind: "class", line: lineNo });
      addSymbol(symbols, { name: relation[3], kind: "class", line: lineNo });
    }
  });
}

const ER_RELATION_RE = /([\w-]+)\s*[\|\}o\{]*[-\.]{2,}[\|\}o\{]*\s*([\w-]+)\s*:/g;

function extractEr(lines: string[], symbols: Map<string, MermaidSymbol>): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "");
    if (!line.trim()) return;

    const entityBlock = /^\s*([\w-]+)\s*\{\s*$/.exec(line);
    if (entityBlock) {
      addSymbol(symbols, { name: entityBlock[1], kind: "entity", line: lineNo });
      return;
    }

    for (const relation of line.matchAll(ER_RELATION_RE)) {
      addSymbol(symbols, { name: relation[1], kind: "entity", line: lineNo });
      addSymbol(symbols, { name: relation[2], kind: "entity", line: lineNo });
    }
  });
}

const STATE_AS_RE = /^\s*state\s+"([^"]+)"\s+as\s+([\w-]+)/;
const STATE_DECL_RE = /^\s*state\s+([\w-]+)/;
const STATE_TRANSITION_RE = /([\w-]+|\[\*\])\s*-->\s*([\w-]+|\[\*\])/g;

function extractState(lines: string[], symbols: Map<string, MermaidSymbol>): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "");
    if (!line.trim()) return;

    const aliased = STATE_AS_RE.exec(line);
    if (aliased) {
      addSymbol(symbols, {
        name: aliased[2],
        kind: "state",
        line: lineNo,
        label: aliased[1],
      });
      return;
    }

    const declaration = STATE_DECL_RE.exec(line);
    if (declaration) {
      addSymbol(symbols, {
        name: declaration[1],
        kind: "state",
        line: lineNo,
      });
    }

    for (const transition of line.matchAll(STATE_TRANSITION_RE)) {
      for (const endpoint of [transition[1], transition[2]]) {
        if (endpoint === "[*]") continue;
        addSymbol(symbols, { name: endpoint, kind: "state", line: lineNo });
      }
    }
  });
}

export function extractSymbols(code: string): MermaidSymbol[] {
  if (!code.trim()) return [];

  const symbols = new Map<string, MermaidSymbol>();
  const lines = code.split("\n");

  switch (classifyHeader(code)) {
    case "flowchart":
      extractFlowchart(lines, symbols);
      break;
    case "sequence":
      extractSequence(lines, symbols);
      break;
    case "class":
      extractClass(lines, symbols);
      break;
    case "er":
      extractEr(lines, symbols);
      break;
    case "state":
      extractState(lines, symbols);
      break;
    default:
      break;
  }

  return Array.from(symbols.values());
}
