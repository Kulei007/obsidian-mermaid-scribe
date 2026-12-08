export const PRESET_COLORS = [
  "#e93147",
  "#ec7500",
  "#e0ac00",
  "#08b94e",
  "#00bfbc",
  "#086ddd",
  "#7852ee",
  "#d53984",
  "#ffffff",
  "#a1a1a1",
  "#555555",
  "#111111",
];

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
