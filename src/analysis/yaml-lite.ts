export type YamlValue =
  | string
  | number
  | boolean
  | null
  | YamlValue[]
  | { [key: string]: YamlValue };

interface Line {
  indent: number;
  text: string;
}

function stripComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const char = line.charAt(i);
    if (char === "'" && !inDouble) inSingle = !inSingle;
    else if (char === '"' && !inSingle) inDouble = !inDouble;
    else if (char === "#" && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(line.charAt(i - 1))) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

function parseScalar(raw: string): YamlValue {
  const text = raw.trim();
  if (!text) return null;

  if (text.length >= 2) {
    const first = text.charAt(0);
    const last = text.charAt(text.length - 1);
    if ((first === '"' || first === "'") && last === first) {
      return text.slice(1, -1);
    }
  }

  if (/^(true|false)$/i.test(text)) return /^true$/i.test(text);
  if (/^null$/i.test(text)) return null;
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  return text;
}

/** Minimal YAML subset for mermaid frontmatter: nested mappings and scalars. */
export function parseYamlSubset(source: string): Record<string, YamlValue> {
  const lines: Line[] = [];
  for (const raw of source.split("\n")) {
    const stripped = stripComment(raw);
    if (!stripped.trim()) continue;
    const indent = stripped.match(/^[ \t]*/)?.[0].replace(/\t/g, "  ").length ?? 0;
    lines.push({ indent, text: stripped.trim() });
  }

  let index = 0;

  function parseBlock(indent: number): Record<string, YamlValue> {
    const result: Record<string, YamlValue> = {};

    while (index < lines.length) {
      const line = lines[index];
      if (line.indent < indent) break;
      if (line.indent > indent) {
        index++;
        continue;
      }

      const match = /^([^:]+):\s*(.*)$/.exec(line.text);
      if (!match) {
        index++;
        continue;
      }

      const key = match[1].trim().replace(/^["']|["']$/g, "");
      const rest = match[2];
      index++;

      if (rest.trim() === "") {
        if (index < lines.length && lines[index].indent > indent) {
          result[key] = parseBlock(lines[index].indent);
        } else {
          result[key] = null;
        }
      } else {
        result[key] = parseScalar(rest);
      }
    }

    return result;
  }

  if (lines.length === 0) return {};
  return parseBlock(lines[0].indent);
}
