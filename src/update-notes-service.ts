import { requestUrl } from "obsidian";
import {
  parseGitHubReleases,
  RELEASE_NOTES_CACHE_TTL_MS,
  RELEASE_NOTES_TIMEOUT_MS,
  RELEASES_API_URL,
  ReleaseNote,
  ReleaseNotesQuery,
  selectReleaseNotes,
} from "./release-notes";

/**
 * Fetches public release notes only when a user opens the update-notes UI.
 * Successful responses are cached briefly in memory; failures are not cached.
 */
export class UpdateNotesService {
  private cache: ReleaseNote[] | null = null;
  private cachedAt = 0;
  private inFlight: Promise<ReleaseNote[]> | null = null;

  async getNotes(query: ReleaseNotesQuery): Promise<ReleaseNote[]> {
    const entries = await this.loadReleases();
    return selectReleaseNotes(entries, query);
  }

  private async loadReleases(): Promise<ReleaseNote[]> {
    if (
      this.cache &&
      Date.now() - this.cachedAt < RELEASE_NOTES_CACHE_TTL_MS
    ) {
      return this.cache;
    }
    if (this.inFlight) return this.inFlight;

    const request = this.requestReleases()
      .then((entries) => {
        this.cache = entries;
        this.cachedAt = Date.now();
        return entries;
      })
      .finally(() => {
        this.inFlight = null;
      });
    this.inFlight = request;
    return request;
  }

  private async requestReleases(): Promise<ReleaseNote[]> {
    let timeoutId: number | null = null;
    const timeout = new Promise<never>((_resolve, reject) => {
      timeoutId = window.setTimeout(() => {
        reject(new Error("GitHub release notes request timed out"));
      }, RELEASE_NOTES_TIMEOUT_MS);
    });

    try {
      const response = await Promise.race([
        requestUrl({
          url: RELEASES_API_URL,
          method: "GET",
          headers: {
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          throw: false,
        }),
        timeout,
      ]);
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`GitHub release notes request failed (${response.status})`);
      }

      let payload: unknown;
      try {
        payload = JSON.parse(response.text) as unknown;
      } catch {
        throw new Error("GitHub release notes response was not valid JSON");
      }
      return parseGitHubReleases(payload);
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    }
  }
}
