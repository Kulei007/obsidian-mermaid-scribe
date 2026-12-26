import { App, Component, MarkdownRenderer, Modal, setIcon } from "obsidian";
import { getLocale, t } from "../i18n";
import {
  formatReleaseDate,
  localizeReleaseNote,
  RELEASES_PAGE_URL,
  ReleaseNote,
  ReleaseNotesQuery,
  stripReleaseNoteMetadata,
} from "../release-notes";
import { UpdateNotesService } from "../update-notes-service";

export class WhatsNewModal extends Modal {
  private bodyEl: HTMLElement | null = null;
  private footerEl: HTMLElement | null = null;
  private renderComponent: Component | null = null;
  private closed = false;
  private loadToken = 0;

  constructor(
    app: App,
    private readonly updateNotes: UpdateNotesService,
    private readonly query: ReleaseNotesQuery,
    private readonly currentVersion: string,
  ) {
    super(app);
  }

  onOpen(): void {
    this.closed = false;
    const token = ++this.loadToken;
    this.modalEl.addClass("mermaid-scribe-updates-modal");
    this.contentEl.addClass("mermaid-scribe-updates-content");
    this.contentEl.empty();
    this.renderComponent = new Component();
    this.renderComponent.load();

    const header = this.contentEl.createDiv({
      cls: "mermaid-scribe-updates-header",
    });
    header.createEl("h2", { text: t("updates.title") });
    const subtitle =
      this.query.kind === "updated"
        ? t("updates.subtitle.updated", {
            version: this.query.throughVersion,
          })
        : t("updates.subtitle.recent");
    header.createDiv({
      cls: "mermaid-scribe-updates-subtitle",
      text: subtitle,
    });

    this.bodyEl = this.contentEl.createDiv({
      cls: "mermaid-scribe-updates-body",
      attr: { "aria-live": "polite" },
    });
    this.footerEl = this.contentEl.createDiv({
      cls: "mermaid-scribe-updates-footer",
    });
    void this.load(token);
  }

  onClose(): void {
    this.closed = true;
    this.loadToken++;
    this.bodyEl = null;
    this.footerEl = null;
    this.renderComponent?.unload();
    this.renderComponent = null;
    this.contentEl.empty();
  }

  private async load(token: number): Promise<void> {
    this.showLoading();
    try {
      const notes = await this.updateNotes.getNotes(this.query);
      if (this.closed || token !== this.loadToken) return;
      if (notes.length === 0) {
        this.showUnavailable();
        return;
      }
      await this.showNotes(notes, token);
    } catch (error) {
      console.error("Mermaid Scribe: failed to load release notes", error);
      if (!this.closed && token === this.loadToken) {
        this.showUnavailable();
      }
    }
  }

  private showLoading(): void {
    const body = this.bodyEl;
    if (!body) return;
    body.empty();
    body.removeClass("is-unavailable");
    body.setAttr("aria-busy", "true");
    const loading = body.createDiv({
      cls: "mermaid-scribe-updates-loading",
    });
    loading.createDiv({ cls: "mermaid-scribe-updates-spinner" });
    loading.createSpan({ text: t("updates.loading") });
    this.footerEl?.empty();
  }

  private showUnavailable(): void {
    const body = this.bodyEl;
    if (!body) return;
    body.empty();
    body.addClass("is-unavailable");
    body.setAttr("aria-busy", "false");
    body.createDiv({
      cls: "mermaid-scribe-updates-unavailable",
      text: t("updates.unavailable"),
    });
    this.renderFooter(true);
  }

  private async showNotes(notes: ReleaseNote[], token: number): Promise<void> {
    const body = this.bodyEl;
    const component = this.renderComponent;
    if (!body || !component) return;
    body.empty();
    body.removeClass("is-unavailable");
    body.setAttr("aria-busy", "false");
    const list = body.createDiv({ cls: "mermaid-scribe-updates-list" });

    for (const note of notes) {
      const card = list.createDiv({ cls: "mermaid-scribe-updates-card" });
      const isCurrent = note.version === this.currentVersion;
      if (isCurrent) {
        card.addClass("is-current");
      }
      const meta = card.createDiv({ cls: "mermaid-scribe-updates-meta" });
      meta.createSpan({
        cls: "mermaid-scribe-updates-version",
        text: note.version,
      });
      if (isCurrent) {
        meta.createSpan({
          cls: "mermaid-scribe-updates-current",
          text: t("updates.currentVersion"),
        });
      }
      const date = formatReleaseDate(note.publishedAt);
      if (date) {
        meta.createSpan({
          cls: "mermaid-scribe-updates-date",
          text: date,
        });
      }
      const markdownEl = card.createDiv({
        cls: "mermaid-scribe-updates-markdown markdown-rendered",
      });
      await MarkdownRenderer.render(
        this.app,
        stripReleaseNoteMetadata(
          localizeReleaseNote(note, getLocale()),
          note.version,
          Boolean(date),
        ),
        markdownEl,
        "",
        component,
      );
      if (this.closed || token !== this.loadToken) return;
    }

    if (this.closed || token !== this.loadToken) return;
    this.renderFooter(false);
  }

  private renderFooter(githubPrimary: boolean): void {
    const footer = this.footerEl;
    if (!footer) return;
    footer.empty();

    const github = footer.createEl("button", {
      cls: "mermaid-scribe-updates-github",
      attr: { type: "button" },
    });
    if (githubPrimary) github.addClass("mod-cta");
    const icon = github.createSpan({
      cls: "mermaid-scribe-updates-github-icon",
    });
    setIcon(icon, "external-link");
    github.createSpan({ text: t("updates.openGithub") });
    github.addEventListener("click", () => {
      window.open(RELEASES_PAGE_URL, "_blank");
    });

    const close = footer.createEl("button", {
      attr: { type: "button" },
      text: t("updates.close"),
    });
    if (!githubPrimary) close.addClass("mod-cta");
    close.addEventListener("click", () => this.close());
  }
}
