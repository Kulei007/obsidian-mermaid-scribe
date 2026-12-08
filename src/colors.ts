/** draw.io quick-style fills (classic mxgraph pastel set). */
export const QUICK_FILLS = [
  "#ffffff",
  "#f5f5f5",
  "#dae8fc",
  "#d5e8d4",
  "#ffe6cc",
  "#fff2cc",
  "#f8cecc",
  "#e1d5e7",
];

/** Border colors used by the draw.io quick styles (for swatch outlines). */
export const QUICK_STROKES = [
  "#000000",
  "#666666",
  "#6c8ebf",
  "#82b366",
  "#d79b00",
  "#d6b656",
  "#b85450",
  "#9673a6",
];

/** draw.io standard color grid (5 rows x 8 columns). */
export const STANDARD_COLORS = [
  "#000000",
  "#993300",
  "#333300",
  "#003300",
  "#003366",
  "#000080",
  "#333399",
  "#333333",
  "#800000",
  "#ff6600",
  "#808000",
  "#008000",
  "#008080",
  "#0000ff",
  "#666699",
  "#808080",
  "#ff0000",
  "#ff9900",
  "#99cc00",
  "#339966",
  "#33cccc",
  "#3366ff",
  "#800080",
  "#999999",
  "#ff00ff",
  "#ffcc00",
  "#ffff00",
  "#00ff00",
  "#00ffff",
  "#00ccff",
  "#993366",
  "#c0c0c0",
  "#ff99cc",
  "#ffcc99",
  "#ffff99",
  "#ccffcc",
  "#ccffff",
  "#99ccff",
  "#cc99ff",
  "#ffffff",
];

/** Default candidates offered by the `#` trigger. */
export const PRESET_COLORS = QUICK_FILLS;

export function normalizeHex(value: string): string | null {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;

  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  if (/^#[0-9a-f]{6}$/.test(withHash)) return withHash;

  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(withHash);
  if (short) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  }

  return null;
}

export type ColorFormat = "hex" | "rgb" | "rgba";

/**
 * Detects the color notation expected at the cursor: inside an unclosed
 * `rgb(` or `rgba(`, or right after the sequence-diagram `rect` keyword,
 * the CSS function form is required; otherwise hex is the default.
 */
export function detectColorFormat(textBeforeCursor: string): ColorFormat {
  if (/(?:^|\s)rect\s*$/i.test(textBeforeCursor)) return "rgb";

  const lower = textBeforeCursor.toLowerCase();
  const matches: Array<{ index: number; length: number; format: ColorFormat }> = [];

  const re = /(rgba?)\(/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(lower)) !== null) {
    const index = match.index;
    if (index > 0 && /\w/.test(lower.charAt(index - 1))) continue;
    matches.push({
      index,
      length: match[0].length,
      format: match[1] === "rgba" ? "rgba" : "rgb",
    });
  }

  const last = matches[matches.length - 1];
  if (!last) return "hex";
  if (lower.slice(last.index + last.length).includes(")")) return "hex";

  return last.format;
}

export function hexToRgb(
  hex: string,
): { r: number; g: number; b: number } | null {
  const normalized = normalizeHex(hex);
  if (!normalized) return null;

  return {
    r: parseInt(normalized.slice(1, 3), 16),
    g: parseInt(normalized.slice(3, 5), 16),
    b: parseInt(normalized.slice(5, 7), 16),
  };
}

export function formatColor(
  hex: string,
  format: ColorFormat,
  alpha = 1,
): string {
  if (format === "hex") return hex;

  const rgb = hexToRgb(hex);
  if (!rgb) return hex;

  if (format === "rgba") {
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
  }
  return `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
}

/** rgb/rgba components without the wrapper, for insertion inside `rgb(`. */
export function formatColorComponents(
  hex: string,
  format: ColorFormat,
  alpha = 1,
): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const base = `${rgb.r}, ${rgb.g}, ${rgb.b}`;
  return format === "rgba" ? `${base}, ${alpha}` : base;
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * Parses user input in the color dialog: `#rrggbb`, `#rgb`,
 * `rgb(r, g, b)`, `rgba(r, g, b, a)` or bare `r, g, b[, a]`.
 */
export function parseColorInput(
  text: string,
): { hex: string; alpha?: number } | null {
  const hex = normalizeHex(text);
  if (hex) return { hex };

  const trimmed = text.trim();
  const wrapped =
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([01](?:\.\d+)?))?\s*\)$/i.exec(
      trimmed,
    );
  const bare =
    /^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([01](?:\.\d+)?))?$/.exec(
      trimmed,
    );
  const match = wrapped ?? bare;
  if (!match) return null;

  const components = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (components.some((value) => value < 0 || value > 255)) return null;

  return {
    hex: rgbToHex(components[0], components[1], components[2]),
    alpha: match[4] === undefined ? undefined : Number(match[4]),
  };
}
