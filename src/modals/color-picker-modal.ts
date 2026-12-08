import { App, Modal, Notice, Setting } from "obsidian";
import { t } from "../i18n";
import {
  normalizeHex,
  QUICK_FILLS,
  QUICK_STROKES,
  STANDARD_COLORS,
} from "../colors";

export class ColorPickerModal extends Modal {
  private value: string;
  private previewEl!: HTMLElement;
  private colorInput!: HTMLInputElement;
  private hexInput!: HTMLInputElement;

  constructor(
    app: App,
    initial: string | undefined,
    private readonly onChoose: (hex: string) => void,
    private readonly onCancel?: () => void,
  ) {
    super(app);
    this.value = normalizeHex(initial ?? "") ?? "#dae8fc";
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("mermaid-scribe-color-modal");
    contentEl.createEl("h2", { text: t("color.title") });

    // Current color: preview swatch + hex field + native picker.
    const header = contentEl.createDiv({ cls: "mermaid-scribe-color-header" });
    this.previewEl = header.createDiv({ cls: "mermaid-scribe-color-preview" });
    this.previewEl.style.backgroundColor = this.value;

    this.hexInput = header.createEl("input", {
      attr: { type: "text", spellcheck: "false" },
      cls: "mermaid-scribe-color-hex",
    });
    this.hexInput.value = this.value;
    this.hexInput.addEventListener("input", () => {
      const normalized = normalizeHex(this.hexInput.value);
      if (normalized) {
        this.setValue(normalized, false);
      }
    });

    this.colorInput = header.createEl("input", {
      attr: { type: "color", title: t("color.pickFromHash") },
      cls: "mermaid-scribe-color-native",
    });
    this.colorInput.value = this.value;
    this.colorInput.addEventListener("input", () => {
      this.setValue(this.colorInput.value, true);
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
      swatch.style.backgroundColor = fill;
      swatch.style.borderColor = QUICK_STROKES[index] ?? fill;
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
      swatch.style.backgroundColor = color;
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
            const normalized = normalizeHex(this.hexInput.value);
            if (!normalized) {
              new Notice(t("color.invalid"));
              return;
            }
            this.confirm(normalized);
          }),
      );
  }

  private setValue(hex: string, syncInput = true): void {
    this.value = hex;
    this.previewEl.style.backgroundColor = hex;
    this.colorInput.value = hex;
    if (syncInput) this.hexInput.value = hex;
  }

  private confirm(hex: string): void {
    this.confirmed = true;
    this.close();
    this.onChoose(hex);
  }

  private confirmed = false;

  onClose(): void {
    this.contentEl.empty();
    if (!this.confirmed) {
      this.onCancel?.();
    }
  }
}
