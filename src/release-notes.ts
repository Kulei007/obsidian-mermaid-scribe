export const RELEASES_API_URL =
  "https://api.github.com/repos/Kulei007/obsidian-mermaid-scribe/releases?per_page=10";
export const RELEASES_PAGE_URL =
  "https://github.com/Kulei007/obsidian-mermaid-scribe/releases";

export const RELEASE_NOTES_LIMIT = 5;
export const RELEASE_NOTES_CACHE_TTL_MS = 5 * 60 * 1000;
export const RELEASE_NOTES_TIMEOUT_MS = 10 * 1000;
export const UPDATE_NOTICE_DELAY_MS = 2500;
export const UPDATE_NOTICE_DURATION_MS = 20 * 1000;

export type ReleaseNotesLanguage = "en" | "zh-cn";

export interface ReleaseNote {
  version: string;
  tag: string;
  body: string;
  htmlUrl: string;
  publishedAt: string | null;
}

export type ReleaseNotesQuery =
  | { kind: "recent" }
  | { kind: "updated"; fromVersion: string; throughVersion: string };

interface ParsedVersion {
  core: [number, number, number];
  prerelease: string[];
}

interface ParsedRelease {
  version: ParsedVersion;
  note: ReleaseNote;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseVersion(value: string): ParsedVersion | null {
  const match =
    /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
      value.trim(),
    );
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

function comparePrerelease(
  left: string[],
  right: string[],
): number {
  if (left.length === 0 && right.length === 0) return 0;
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;

  const count = Math.max(left.length, right.length);
  for (let index = 0; index < count; index++) {
    const a = left[index];
    const b = right[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (a === b) continue;

    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) return Number(a) - Number(b);
    if (aNumeric) return -1;
    if (bNumeric) return 1;
    return a < b ? -1 : 1;
  }
  return 0;
}

function compareParsedVersions(left: ParsedVersion, right: ParsedVersion): number {
  for (let index = 0; index < left.core.length; index++) {
    const difference = left.core[index] - right.core[index];
    if (difference !== 0) return difference;
  }
  return comparePrerelease(left.prerelease, right.prerelease);
}

/** Returns null when either value is not a valid semantic version. */
export function compareVersions(left: string, right: string): number | null {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return null;
  return compareParsedVersions(a, b);
}

function fenceMarker(line: string): string | null {
  const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  return match ? match[1] : null;
}

function findH1Lines(lines: string[]): number[] {
  const headings: number[] = [];
  let fence: { character: string; length: number } | null = null;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const marker = fenceMarker(line);
    if (fence) {
      if (
        marker &&
        marker[0] === fence.character &&
        marker.length >= fence.length &&
        /^ {0,3}(`{3,}|~{3,})[ \t]*$/.test(line)
      ) {
        fence = null;
      }
      continue;
    }
    if (marker) {
      fence = { character: marker[0], length: marker.length };
      continue;
    }
    if (/^ {0,3}#[ \t]+/.test(line)) headings.push(index);
  }
  return headings;
}

function trimSection(lines: string[]): string {
  const horizontalRule =
    /^ {0,3}(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/;
  let end = lines.length;
  while (
    end > 0 &&
    (lines[end - 1].trim() === "" || horizontalRule.test(lines[end - 1]))
  ) {
    end--;
  }
  return lines.slice(0, end).join("\n").trim();
}

/**
 * Picks the Chinese or English half of a bilingual Release body. Bodies that
 * do not have the two template H1 headings are shown whole rather than hidden.
 */
export function localizeReleaseNote(
  note: ReleaseNote,
  language: ReleaseNotesLanguage,
): string {
  const body = note.body.replace(/\r\n?/g, "\n").trim();
  const lines = body.split("\n").filter((line) => {
    const text = line.trim();
    return !(
      /(?:完整变更|full[ \t]+changelog)[^\n]*[：:]/i.test(text) &&
      /https?:\/\/github\.com\/\S+\/compare\/\S+/.test(text)
    );
  });
  const cleaned = trimSection(lines);
  const headings = findH1Lines(lines);
  if (headings.length < 2) return cleaned;

  const chinese = trimSection(lines.slice(0, headings[1]));
  const english = trimSection(lines.slice(headings[1]));
  const selected = language === "zh-cn" ? chinese : english;
  return selected || cleaned;
}

/** Formats a GitHub release timestamp in the viewer's local calendar date. */
export function formatReleaseDate(publishedAt: string | null): string {
  if (!publishedAt) return "";
  const date = new Date(publishedAt);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The dialog shows the version, current badge and date in a dedicated header.
 * The current template omits them from Markdown; older notes may still contain
 * a version-prefixed heading or date line, which are normalized here.
 */
export function stripReleaseNoteMetadata(
  markdown: string,
  version: string,
  removeDate: boolean,
): string {
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headingPrefix = new RegExp(
    `^(#{1,6})[ \\t]+${escapedVersion}(?:[ \\t]*[-–—:][ \\t]*|[ \\t]+|$)`,
    "m",
  );
  let result = markdown.replace(headingPrefix, "$1 ");
  if (removeDate) {
    result = result.replace(
      /^(#{1,6}[ \t]+[^\n]*\n(?:[ \t]*\n)*)[0-9]{4}-[0-9]{2}-[0-9]{2}[ \t]*(?:\n+|$)/m,
      "$1",
    );
  }
  return result;
}

/** Validates the GitHub Releases response and keeps stable, non-empty notes. */
export function parseGitHubReleases(payload: unknown): ReleaseNote[] {
  if (!Array.isArray(payload)) {
    throw new Error("Invalid GitHub Releases response");
  }

  const parsed: ParsedRelease[] = [];
  for (const item of payload) {
    if (!isRecord(item)) continue;
    if (item.draft === true || item.prerelease === true) continue;

    const tag = typeof item.tag_name === "string" ? item.tag_name.trim() : "";
    const version = parseVersion(tag);
    const body = typeof item.body === "string" ? item.body.trim() : "";
    if (!version || !body) continue;

    const htmlUrl =
      typeof item.html_url === "string" && item.html_url
        ? item.html_url
        : `${RELEASES_PAGE_URL}/tag/${encodeURIComponent(tag)}`;
    const publishedAtValue = item.published_at ?? item.created_at;
    const publishedAt =
      typeof publishedAtValue === "string" && publishedAtValue.trim()
        ? publishedAtValue.trim()
        : null;
    parsed.push({
      version,
      note: {
        version: tag.replace(/^v/, ""),
        tag,
        body,
        htmlUrl,
        publishedAt,
      },
    });
  }

  parsed.sort((left, right) =>
    compareParsedVersions(right.version, left.version),
  );
  return parsed.map((item) => item.note);
}

export function selectReleaseNotes(
  entries: ReleaseNote[],
  query: ReleaseNotesQuery,
): ReleaseNote[] {
  let candidates = entries;
  if (query.kind === "updated") {
    const from = parseVersion(query.fromVersion);
    const through = parseVersion(query.throughVersion);
    if (!from || !through) return [];
    candidates = entries.filter((entry) => {
      const version = parseVersion(entry.version);
      if (!version) return false;
      return (
        compareParsedVersions(version, from) > 0 &&
        compareParsedVersions(version, through) <= 0
      );
    });
  }

  return [...candidates]
    .sort((left, right) => {
      const a = parseVersion(left.version);
      const b = parseVersion(right.version);
      if (!a || !b) return 0;
      return compareParsedVersions(b, a);
    })
    .slice(0, RELEASE_NOTES_LIMIT);
}
