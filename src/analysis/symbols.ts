import { firstHeaderLineAfterFrontmatter } from "./frontmatter";
import {
  detectDiagramTypeFromHeader,
  type DiagramType,
} from "./diagram-type";

export type SymbolKind =
  | "node"
  | "subgraph"
  | "participant"
  | "class"
  | "member"
  | "entity"
  | "state"
  | "section"
  | "task"
  | "slice"
  | "commit"
  | "branch"
  | "category"
  | "series"
  | "service"
  | "group"
  | "item";

export interface MermaidSymbol {
  name: string;
  kind: SymbolKind;
  /** 1-based line of the first occurrence within the parsed text. */
  line: number;
  label?: string;
  container?: string;
}

function classifyHeader(code: string): DiagramType | "generic" {
  const lines = code.split("\n");
  const index = firstHeaderLineAfterFrontmatter(
    (line) => lines[line] ?? "",
    lines.length - 1,
  );
  if (index < 0) return "generic";
  for (let i = index; i < lines.length; i++) {
    const text = lines[i].trim();
    if (!text || text.startsWith("%%")) continue;
    return detectDiagramTypeFromHeader(text) ?? "generic";
  }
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

/** Extracts the visible label inside a flowchart/block shape such as `["Text"]`. */
function shapeLabel(shape: string): string | undefined {
  let text = shape.trim();
  text = text.replace(/^[([{>]+/, "").replace(/[)\]}>]+$/, "");
  text = text.replace(/^[/\\]+|[/\\]+$/g, "");
  text = text.trim();
  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")))
  ) {
    text = text.slice(1, -1);
  }
  text = text.trim();
  return text || undefined;
}

function extractFlowchart(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "");
    if (!line.trim()) return;

    const subgraphAlias = /^\s*subgraph\s+([\w-]+)\s*\[([^\]]+)\]\s*$/.exec(
      line,
    );
    if (subgraphAlias) {
      addSymbol(symbols, {
        name: subgraphAlias[1],
        kind: "subgraph",
        line: lineNo,
        label: unquote(subgraphAlias[2]),
      });
      return;
    }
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
      const label = shapeLabel(match[2]);
      addSymbol(symbols, {
        name: match[1],
        kind: "node",
        line: lineNo,
        label: label && label !== match[1] ? label : undefined,
      });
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
  /([\w-]+)\s*(?:-->>|->>|-->|->|--x|-x|--\)|-\))[+-]?\s*([\w-]+)\s*:/g;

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

    const aliasedClass = /^\s*class\s+([\w-]+)\s*\["([^"]+)"\]\s*(\{\s*)?$/.exec(
      line,
    );
    if (aliasedClass) {
      if (aliasedClass[3]) currentClass = aliasedClass[1];
      addSymbol(symbols, {
        name: aliasedClass[1],
        kind: "class",
        line: lineNo,
        label: aliasedClass[2],
      });
      return;
    }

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

const ER_RELATION_RE = /([\w-]+)\s*[|}o{]*[-.]{2,}[|}o{]*\s*([\w-]+)\s*:/g;

function extractEr(lines: string[], symbols: Map<string, MermaidSymbol>): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "");
    if (!line.trim()) return;

    const aliasedEntity = /^\s*([\w-]+)\s*\[([^\]]+)\]\s*(\{\s*)?$/.exec(line);
    if (aliasedEntity) {
      addSymbol(symbols, {
        name: aliasedEntity[1],
        kind: "entity",
        line: lineNo,
        label: unquote(aliasedEntity[2]),
      });
      return;
    }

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

function unquote(value: string): string {
  const text = value.trim();
  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")))
  ) {
    return text.slice(1, -1);
  }
  return text;
}

const GANTT_DIRECTIVES = new Set([
  "title",
  "dateformat",
  "axisformat",
  "tickinterval",
  "excludes",
  "includes",
  "todaymarker",
  "weekday",
  "inclusiveenddates",
  "topaxis",
  "displaymode",
  "acctitle",
  "accdescr",
  "click",
]);

function extractGantt(lines: string[], symbols: Map<string, MermaidSymbol>): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line) return;
    if (/^gantt\b/i.test(line)) return;

    const section = /^section\s+(.+)$/i.exec(line);
    if (section) {
      addSymbol(symbols, {
        name: section[1].trim(),
        kind: "section",
        line: lineNo,
      });
      return;
    }

    const colon = line.indexOf(":");
    if (colon < 0) return;
    const label = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1).trim();
    if (!label || GANTT_DIRECTIVES.has(label.toLowerCase())) return;

    const parts = rest.split(",").map((part) => part.trim());
    const id = parts[0];
    const metadataPrefixes = [
      "after",
      "until",
      "crit",
      "done",
      "active",
      "milestone",
      "vert",
    ];
    const isId =
      /^[\w-]+$/.test(id) &&
      !metadataPrefixes.some(
        (prefix) => id === prefix || id.startsWith(`${prefix} `),
      );
    if (isId) {
      addSymbol(symbols, {
        name: id,
        kind: "task",
        line: lineNo,
        label,
      });
    } else {
      addSymbol(symbols, { name: label, kind: "task", line: lineNo });
    }
  });
}

function extractPie(lines: string[], symbols: Map<string, MermaidSymbol>): void {
  lines.forEach((raw, index) => {
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line || /^pie\b/i.test(line)) return;
    const slice = /^"([^"]+)"\s*:\s*[\d.]+/.exec(line);
    if (slice) {
      addSymbol(symbols, {
        name: slice[1],
        kind: "slice",
        line: index + 1,
      });
    }
  });
}

function extractMindmap(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line || /^mindmap\b/i.test(line) || line.startsWith("::")) return;
    // Mindmap nodes are free-form labels; keep the leading identifier as the
    // reusable symbol rather than inventing syntax that is not addressable.
    const match = /^([A-Za-z_][\w-]*)/.exec(line);
    if (match) {
      addSymbol(symbols, {
        name: match[1],
        kind: "node",
        line: index + 1,
      });
    }
  });
}

function extractTimeline(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line || /^timeline\b/i.test(line)) return;
    if (/^(?:title|accTitle|accDescr)\b/i.test(line)) return;
    const section = /^section\s+(.+)$/i.exec(line);
    if (section) {
      addSymbol(symbols, {
        name: section[1].trim(),
        kind: "section",
        line: lineNo,
      });
      return;
    }
    if (!line.includes(":")) return;
    // Timeline syntax is `period : event` (and `: event` for continuations).
    // Offer the event names, not the time period, as completion symbols.
    const parts = line.split(":");
    for (const part of parts.slice(1)) {
      const name = part.trim();
      if (name) addSymbol(symbols, { name, kind: "item", line: lineNo });
    }
  });
}

function extractJourney(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line || /^journey\b/i.test(line)) return;
    if (/^(?:title|accTitle|accDescr)\b/i.test(line)) return;
    const section = /^section\s+(.+)$/i.exec(line);
    if (section) {
      addSymbol(symbols, {
        name: section[1].trim(),
        kind: "section",
        line: lineNo,
      });
      return;
    }
    const task = /^([^:]+?)\s*:\s*\d/.exec(line);
    if (task) {
      const name = task[1].trim();
      if (name) addSymbol(symbols, { name, kind: "task", line: lineNo });
    }
  });
}

function extractGitGraph(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line || /^gitGraph\b/i.test(line)) return;

    const branch = /^(?:branch|checkout|switch|merge)\s+([\w./-]+)/.exec(line);
    if (branch) {
      addSymbol(symbols, {
        name: branch[1],
        kind: "branch",
        line: lineNo,
      });
      return;
    }
    const commit = /^commit(?:\s+id:\s*["']?([\w-]+)["']?)?/.exec(line);
    if (commit && commit[1]) {
      addSymbol(symbols, {
        name: commit[1],
        kind: "commit",
        line: lineNo,
      });
    }
    const tag = /^tag:\s*["']?([\w.-]+)["']?/.exec(line);
    if (tag) {
      addSymbol(symbols, { name: tag[1], kind: "commit", line: lineNo });
    }
  });
}

function extractQuadrant(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line) return;
    const point = /^"([^"]+)"\s*:\s*\[/.exec(line);
    if (point) {
      addSymbol(symbols, {
        name: point[1],
        kind: "item",
        line: index + 1,
      });
    }
  });
}

function extractXyChart(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line) return;
    const xAxis = /^x-axis\b\s+(.+)$/i.exec(line);
    if (xAxis) {
      const body = xAxis[1].trim();
      const list = /^\[([^\]]+)\]/.exec(body);
      const parts = list
        ? list[1].split(",")
        : body.replace(/^"|"$/g, "").split(",");
      parts.forEach((part) => {
        const name = unquote(part);
        if (name) {
          addSymbol(symbols, {
            name,
            kind: "category",
            line: lineNo,
          });
        }
      });
      return;
    }
    const series = /^(bar|line)\s+(?:"([^"]+)"\s+)?(?:\[|$)/i.exec(line);
    if (series) {
      const name = series[2]?.trim() || series[1];
      addSymbol(symbols, { name, kind: "series", line: lineNo });
    }
  });
}

const BLOCK_KEYWORDS = new Set([
  "block-beta",
  "block",
  "columns",
  "end",
  "style",
  "class",
  "classdef",
  "linkstyle",
  "click",
  "direction",
  "space",
  "acctitle",
  "accdescr",
]);

function extractBlock(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line) return;
    const group = /^block:([\w-]+)/.exec(line);
    if (group) {
      addSymbol(symbols, {
        name: group[1],
        kind: "group",
        line: lineNo,
      });
    }
    for (const match of line.matchAll(FLOWCHART_SHAPE_RE)) {
      const label = shapeLabel(match[2]);
      addSymbol(symbols, {
        name: match[1],
        kind: "node",
        line: lineNo,
        label: label && label !== match[1] ? label : undefined,
      });
    }
    const plain = line.replace(FLOWCHART_SHAPE_RE, " ").split(/[\s,]+/);
    for (const part of plain) {
      if (!/^[A-Za-z_][\w-]*$/.test(part)) continue;
      if (BLOCK_KEYWORDS.has(part.toLowerCase())) continue;
      addSymbol(symbols, { name: part, kind: "node", line: lineNo });
    }
  });
}

function extractArchitecture(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line) return;
    const group = /^group\s+([\w-]+)(?:\([^)]*\))?(?:\[([^\]]+)\])?/.exec(line);
    if (group) {
      addSymbol(symbols, {
        name: group[1],
        kind: "group",
        line: lineNo,
        label: group[2] ? unquote(group[2]) : undefined,
      });
      return;
    }
    const service = /^service\s+([\w-]+)(?:\([^)]*\))?(?:\[([^\]]+)\])?/.exec(line);
    if (service) {
      addSymbol(symbols, {
        name: service[1],
        kind: "service",
        line: lineNo,
        label: service[2] ? unquote(service[2]) : undefined,
      });
      return;
    }
    for (const match of line.matchAll(
      /^\s*([\w-]+)(?:\s*:\s*[A-Za-z])?\s*(?:--|-\.->|-->|<--)\s*(?:[A-Za-z]\s*:\s*)?([\w-]+)/g,
    )) {
      addSymbol(symbols, { name: match[1], kind: "service", line: lineNo });
      addSymbol(symbols, { name: match[2], kind: "service", line: lineNo });
    }
  });
}

function extractRadar(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line) return;
    const axis = /^axis\s+(.+)$/i.exec(line);
    if (axis) {
      axis[1].split(",").forEach((entry) => {
        const id = /^\s*([\w-]+)/.exec(entry)?.[1];
        if (id) {
          addSymbol(symbols, {
            name: id,
            kind: "category",
            line: lineNo,
          });
        }
      });
      return;
    }
    const curve = /^curve\s+([\w-]+)/i.exec(line);
    if (curve) {
      addSymbol(symbols, {
        name: curve[1],
        kind: "series",
        line: lineNo,
      });
    }
  });
}

function extractSankey(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line || /^sankey-beta\b/i.test(line)) return;
    const parts = line.split(",");
    if (parts.length < 3) return;
    for (const part of parts.slice(0, 2)) {
      const name = unquote(part);
      if (name) {
        addSymbol(symbols, {
          name,
          kind: "node",
          line: index + 1,
        });
      }
    }
  });
}

function extractTreemap(
  lines: string[],
  symbols: Map<string, MermaidSymbol>,
): void {
  lines.forEach((raw, index) => {
    const line = raw.replace(/%%.*$/, "").trim();
    if (!line) return;
    const quoted = /^"([^"]+)"/.exec(line);
    if (quoted) {
      addSymbol(symbols, {
        name: quoted[1],
        kind: "item",
        line: index + 1,
      });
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
    case "gantt":
      extractGantt(lines, symbols);
      break;
    case "pie":
      extractPie(lines, symbols);
      break;
    case "mindmap":
      extractMindmap(lines, symbols);
      break;
    case "timeline":
      extractTimeline(lines, symbols);
      break;
    case "gitGraph":
      extractGitGraph(lines, symbols);
      break;
    case "journey":
      extractJourney(lines, symbols);
      break;
    case "quadrant":
      extractQuadrant(lines, symbols);
      break;
    case "xychart":
      extractXyChart(lines, symbols);
      break;
    case "block":
      extractBlock(lines, symbols);
      break;
    case "architecture":
      extractArchitecture(lines, symbols);
      break;
    case "radar":
      extractRadar(lines, symbols);
      break;
    case "sankey":
      extractSankey(lines, symbols);
      break;
    case "treemap":
      extractTreemap(lines, symbols);
      break;
    default:
      break;
  }

  return Array.from(symbols.values());
}
