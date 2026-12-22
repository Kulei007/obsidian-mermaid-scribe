import { App, Modal, Setting, setIcon } from "obsidian";
import { t } from "../i18n";

export interface ExportOptions {
  format: "svg" | "png";
  scale: 1 | 2 | 3;
  transparent: boolean;
}

export class ExportModal extends Modal {
  private format: "svg" | "png" = "png";
  private scale: 1 | 2 | 3 = 2;
  private transparent = false;
  private previewBodyEl: HTMLElement | null = null;
  private previewCanvasEl: HTMLElement | null = null;
  private formatButtons: HTMLButtonElement[] = [];
  private sizeButtons: HTMLButtonElement[] = [];
  private exportButton: HTMLButtonElement | null = null;

  constructor(
    app: App,
    private readonly svgMarkup: string,
    private readonly fileName: string,
    private readonly onExport: (options: ExportOptions) => void,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("mermaid-scribe-export-modal");
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: t("export.title") });
    contentEl.createDiv({
      cls: "mermaid-scribe-export-subtitle",
      text: this.fileName,
    });

    const body = contentEl.createDiv({ cls: "mermaid-scribe-export-body" });
    this.previewBodyEl = body.createDiv({
      cls: "mermaid-scribe-export-preview",
    });
    const badge = this.previewBodyEl.createDiv({
      cls: "mermaid-scribe-export-preview-badge",
    });
    setIcon(badge.createSpan({ cls: "mermaid-scribe-export-preview-badge-icon" }), "eye");
    badge.createSpan({ text: t("export.preview") });
    this.previewCanvasEl = this.previewBodyEl.createDiv({
      cls: "mermaid-scribe-export-preview-canvas",
    });
    const optionsCol = body.createDiv({ cls: "mermaid-scribe-export-options" });

    // Format (segmented chips).
    const formatRow = this.row(optionsCol, t("export.format"));
    this.formatButtons = this.chips(formatRow, [
      { label: "PNG", value: "png" },
      { label: "SVG", value: "svg" },
    ], (value) => {
      this.format = value === "svg" ? "svg" : "png";
      this.refresh();
    });

    // Size (PNG only).
    const sizeRow = this.row(optionsCol, t("export.size"));
    this.sizeButtons = this.chips(sizeRow, [
      { label: "1x", value: "1" },
      { label: "2x", value: "2" },
      { label: "3x", value: "3" },
    ], (value) => {
      this.scale = value === "3" ? 3 : value === "1" ? 1 : 2;
      this.refresh();
    });

    // Transparent background (off by default).
    const toggle = new Setting(optionsCol)
      .setName(t("export.transparent"))
      .addToggle((component) =>
        component.setValue(this.transparent).onChange((value) => {
          this.transparent = value;
          this.renderPreview();
        }),
      );
    toggle.settingEl.addClass("mermaid-scribe-export-toggle");

    const footer = contentEl.createDiv({ cls: "mermaid-scribe-export-footer" });
    const cancel = footer.createEl("button", {
      attr: { type: "button" },
      text: t("export.cancel"),
    });
    cancel.addEventListener("click", () => this.close());
    this.exportButton = footer.createEl("button", {
      attr: { type: "button" },
      cls: "mod-cta",
    });
    this.exportButton.addEventListener("click", () => {
      const options: ExportOptions = {
        format: this.format,
        scale: this.scale,
        transparent: this.transparent,
      };
      this.close();
      this.onExport(options);
    });

    this.refresh();
    this.renderPreview();
  }

  private row(parent: HTMLElement, label: string): HTMLElement {
    const row = parent.createDiv({ cls: "mermaid-scribe-export-row" });
    row.createSpan({ cls: "mermaid-scribe-export-row-label", text: label });
    return row.createDiv({ cls: "mermaid-scribe-export-chips" });
  }

  private chips(
    host: HTMLElement,
    options: Array<{ label: string; value: string }>,
    onSelect: (value: string) => void,
  ): HTMLButtonElement[] {
    return options.map((option) => {
      const button = host.createEl("button", {
        attr: { type: "button" },
        cls: "mermaid-scribe-export-chip",
        text: option.label,
      });
      button.addEventListener("click", () => {
        if (!button.disabled) onSelect(option.value);
      });
      return button;
    });
  }

  /** Keeps chips, disabled states and the primary button label in sync. */
  private refresh(): void {
    this.formatButtons.forEach((button) => {
      button.toggleClass("is-active", button.textContent?.toLowerCase() === this.format);
    });
    const sizeDisabled = this.format === "svg";
    this.sizeButtons.forEach((button, index) => {
      button.disabled = sizeDisabled;
      button.toggleClass("is-active", !sizeDisabled && index === this.scale - 1);
    });
    if (this.exportButton) {
      this.exportButton.setText(
        `${t("export.button")} ${this.format.toUpperCase()}`,
      );
    }
  }

  /** Shows the diagram scaled to fit the preview card (no scrolling). */
  private renderPreview(): void {
    const card = this.previewBodyEl;
    const host = this.previewCanvasEl;
    if (!card || !host) return;
    host.empty();
    card.toggleClass("is-transparent", this.transparent);

    const parsed = new DOMParser().parseFromString(
      this.svgMarkup,
      "image/svg+xml",
    );
    const root = parsed.documentElement;
    if (!root || root.nodeName.toLowerCase() === "parsererror") return;

    // Export-size inline styles (width/height in px, max-width/max-height)
    // would beat the preview CSS and clip tall diagrams; drop them so the
    // card's 100% × 100% box fits the viewBox via preserveAspectRatio.
    for (const property of ["width", "height", "max-width", "max-height"]) {
      root.style.removeProperty(property);
    }

    // The card CSS sets width/height 100% (plus no max caps); the default
    // preserveAspectRatio="xMidYMid meet" then fits the drawing without
    // distortion.
    host.appendChild(root);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
