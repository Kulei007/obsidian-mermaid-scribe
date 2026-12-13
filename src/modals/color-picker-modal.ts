import { App, Modal, Notice, Setting } from "obsidian";
import { t } from "../i18n";
import {
  hexToRgb,
  parseColorInput,
  QUICK_FILLS,
  QUICK_STROKES,
  STANDARD_COLORS,
} from "../colors";

export class ColorPickerModal extends Modal {
  private value: string;
  private alpha: number | undefined;
  private readonly initialText: string | undefined;
  private confirmed = false;
  private previewEl!: HTMLElement;
  private colorInput!: HTMLInputElement;
  private hexEl!: HTMLInputElement;
  private rgbaEl!: HTMLInputElement;
  private alphaEl!: HTMLInputElement;
  private alphaValueEl!: HTMLElement;

  constructor(
    app: App,
    initial: string | undefined,
    private readonly onChoose: (hex: string, alpha?: number) => void,
    private readonly onCancel?: () => void,
  ) {
    super(app);
    this.initialText = initial;
    const parsed = parseColorInput(initial ?? "");
    this.value = parsed?.hex ?? "#dae8fc";
    this.alpha = parsed?.alpha;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("mermaid-scribe-color-modal");
    contentEl.createEl("h2", { text: t("color.title") });

    // Preview swatch + two synced text fields (HEX / rgba) + native picker.
    const header = contentEl.createDiv({ cls: "mermaid-scribe-color-header" });
    this.previewEl = header.createDiv({ cls: "mermaid-scribe-color-preview" });

    const fields = header.createDiv({ cls: "mermaid-scribe-color-fields" });
    this.hexEl = fields.createEl("input", {
      attr: { type: "text", spellcheck: "false" },
      cls: "mermaid-scribe-color-hex",
    });
    this.rgbaEl = fields.createEl("input", {
      attr: { type: "text", spellcheck: "false" },
      cls: "mermaid-scribe-color-rgba",
    });
    this.hexEl.addEventListener("input", () => this.applyInput(this.hexEl));
    this.rgbaEl.addEventListener("input", () => this.applyInput(this.rgbaEl));

    this.colorInput = header.createEl("input", {
      attr: { type: "color", title: t("color.pickFromHash") },
      cls: "mermaid-scribe-color-native",
    });
    this.colorInput.value = this.value;
    this.colorInput.addEventListener("input", () => {
      this.value = this.colorInput.value;
      this.syncFields();
    });

    // Opacity slider: updates alpha, rewrites the rgba field live.
    const alphaRow = contentEl.createDiv({ cls: "mermaid-scribe-color-alpha" });
    alphaRow.createSpan({
      cls: "mermaid-scribe-color-alpha-label",
      text: t("color.alpha"),
    });
    this.alphaEl = alphaRow.createEl("input", {
      cls: "mermaid-scribe-color-alpha-slider",
      attr: { type: "range", min: "0", max: "1", step: "0.05" },
    });
    this.alphaEl.value = String(this.alpha ?? 1);
    this.alphaValueEl = alphaRow.createSpan({
      cls: "mermaid-scribe-color-alpha-value",
      text: String(this.alpha ?? 1),
    });
    this.alphaEl.addEventListener("input", () => {
      const next = Number(this.alphaEl.value);
      this.alpha = next < 1 ? next : undefined;
      this.syncFields();
    });

    // Quick styles (draw.io pastel fills).
    contentEl.createDiv({
      cls: "mermaid-scribe-color-label",
      text: t("color.quickStyles"),
    });
    const quickRow = contentEl.createDiv({ cls: "mermaid-scribe-color-quick" });
    QUICK_FILLS.forEach((fill, index) => {
      const swatch = quickRow.createEl("button", {
        cls: "mermaid-scribe-color-quick-swatch",
        attr: { type: "button", "aria-label": fill },
      });
      swatch.setCssStyles({
        backgroundColor: fill,
        borderColor: QUICK_STROKES[index] ?? fill,
      });
      swatch.addEventListener("click", () => this.setValue(fill));
    });

    // Standard color grid.
    contentEl.createDiv({
      cls: "mermaid-scribe-color-label",
      text: t("color.standardColors"),
    });
    const grid = contentEl.createDiv({ cls: "mermaid-scribe-color-grid" });
    for (const color of STANDARD_COLORS) {
      const swatch = grid.createEl("button", {
        cls: "mermaid-scribe-color-cell",
        attr: { type: "button", "aria-label": color },
      });
      swatch.setCssProps({ "background-color": color });
      swatch.addEventListener("click", () => this.setValue(color));
    }

    new Setting(contentEl)
      .addButton((button) =>
        button.setButtonText(t("color.cancel")).onClick(() => this.close()),
      )
      .addButton((button) =>
        button
          .setButtonText(t("color.insert"))
          .setCta()
          .onClick(() => {
            const parsed =
              parseColorInput(this.hexEl.value) ??
              parseColorInput(this.rgbaEl.value);
            if (!parsed) {
              new Notice(t("color.invalid"));
              return;
            }
            const alpha =
              parsed.alpha !== undefined ? parsed.alpha : this.alpha;
            this.confirmed = true;
            this.close();
            this.onChoose(parsed.hex.toUpperCase(), alpha);
          }),
      );

    this.syncFields();
  }

  private hexText(): string {
    return this.value.toUpperCase();
  }

  private rgbaText(): string {
    const rgb = hexToRgb(this.value);
    return rgb
      ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${this.alpha ?? 1})`
      : this.value;
  }

  /** Re-renders preview and both fields from the canonical value/alpha. */
  private syncFields(except?: HTMLInputElement): void {
    if (except !== this.hexEl) {
      this.hexEl.value = this.hexText();
    }
    if (except !== this.rgbaEl) {
      this.rgbaEl.value = this.rgbaText();
    }
    const rgba = this.rgbaText();
    this.previewEl.setCssProps({ "background-color": rgba });
    this.colorInput.value = this.value;
    if (this.alphaEl) {
      this.alphaEl.value = String(this.alpha ?? 1);
    }
    if (this.alphaValueEl) {
      this.alphaValueEl.textContent = String(this.alpha ?? 1);
    }
  }

  /** Applies an edited field without rewriting the field being typed in. */
  private applyInput(el: HTMLInputElement): void {
    const parsed = parseColorInput(el.value);
    if (!parsed) return;
    this.value = parsed.hex;
    if (parsed.alpha !== undefined) {
      this.alpha = parsed.alpha;
    }
    this.syncFields(el);
  }

  private setValue(hex: string): void {
    this.value = hex;
    this.syncFields();
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.confirmed) {
      this.onCancel?.();
    }
  }
}
