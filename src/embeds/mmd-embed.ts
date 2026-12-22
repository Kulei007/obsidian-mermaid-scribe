import { MarkdownRenderChild, TFile } from "obsidian";
import { t } from "../i18n";
import { renderMermaidInto } from "../rendering/diagram-render";
import { mountFullscreenButton } from "../rendering/fullscreen";
import { openFullscreenExport } from "../rendering/fullscreen-export";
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
    // `interactive-child` keeps Live Preview from replacing the embed with raw
    // text when it is clicked.
    this.containerEl.addClass("mermaid-scribe-embed", "interactive-child");
    this.registerEvent(
      this.plugin.app.vault.on("modify", (file) => {
        if (file.path === this.file.path) {
          void this.render();
        }
      }),
    );
    // Reading view calls loadFile() -> load() -> onload(); Live Preview may
    // only run the Component lifecycle (addChild -> load), so render here.
    void this.render();
  }

  /** Obsidian's embed loaders call this; `addChild` may have loaded us already. */
  loadFile(): void {
    this.load();
  }

  onunload(): void {
    this.renderToken++;
    this.containerEl.empty();
  }

  private async render(): Promise<void> {
    const token = ++this.renderToken;
    this.containerEl.empty();
    const container = this.containerEl.createDiv({
      cls: `mermaid-scribe-embed-content ${this.plugin.alignmentClass()}`,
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

      await renderMermaidInto(
        this.plugin,
        container,
        data.trim(),
        this.file.path,
        this,
      );
      if (token !== this.renderToken) return;
      if (container.querySelector("svg")) {
        mountFullscreenButton(
          this.containerEl,
          () => container.querySelector("svg"),
          this.file.basename,
          (svg) => openFullscreenExport(this.plugin.app, svg, this.file),
        );
      }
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
