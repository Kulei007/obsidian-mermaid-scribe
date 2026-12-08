import { MarkdownRenderer, MarkdownRenderChild, TFile } from "obsidian";
import { t } from "../i18n";
import type MermaidScribePlugin from "../main";

export class MermaidEmbed extends MarkdownRenderChild {
  private renderToken = 0;

  constructor(
    private readonly plugin: MermaidScribePlugin,
    containerEl: HTMLElement,
    private readonly file: TFile,
  ) {
    super(containerEl);
  }

  onload(): void {
    this.containerEl.addClass("mermaid-scribe-embed");
    this.registerEvent(
      this.plugin.app.vault.on("modify", (file) => {
        if (file.path === this.file.path) {
          void this.render();
        }
      }),
    );
  }

  /** Obsidian calls this once the embed is added to the note. */
  loadFile(): void {
    // Make sure the component lifecycle is started even on versions that
    // only call loadFile() on embed components.
    this.load();
    void this.render();
  }

  onunload(): void {
    this.renderToken++;
    this.containerEl.empty();
  }

  private async render(): Promise<void> {
    const token = ++this.renderToken;
    this.containerEl.empty();
    const container = this.containerEl.createDiv({
      cls: "mermaid-scribe-embed-content",
    });

    try {
      const data = await this.plugin.app.vault.cachedRead(this.file);
      if (token !== this.renderToken) return;

      if (!data.trim()) {
        container.createDiv({
          cls: "mermaid-scribe-embed-empty",
          text: t("embed.empty"),
        });
        return;
      }

      const markdown = ["```mermaid", data.trim(), "```"].join("\n");
      await MarkdownRenderer.render(
        this.plugin.app,
        markdown,
        container,
        this.file.path,
        this,
      );
    } catch (error) {
      if (token !== this.renderToken) return;
      container.empty();
      container.createDiv({
        cls: "mermaid-scribe-error",
        text: String(error),
      });
    }
  }
}
