import { App, Modal, Notice, Setting } from "obsidian";
import { t } from "../i18n";
import {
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
  private inputEl!: HTMLInputElement;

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

    // Current color: preview swatch + text field + native picker.
    const header = contentEl.createDiv({ cls: "mermaid-scribe-color-header" });
    this.previewEl = header.createDiv({ cls: "mermaid-scribe-color-preview" });
    this.previewEl.style.backgroundColor = this.value;

    this.inputEl = header.createEl("input", {
      attr: { type: "text", spellcheck: "false" },
      cls: "mermaid-scribe-color-hex",
    });
    this.inputEl.value =
      this.initialText && parseColorInput(this.initialText)
        ? this.initialText
        : this.value;
    this.inputEl.addEventListener("input", () => {
      const parsed = parseColorInput(this.inputEl.value);
      if (parsed) {
        this.value = parsed.hex;
        this.alpha = parsed.alpha;
        this.previewEl.style.backgroundColor = parsed.hex;
        this.colorInput.value = parsed.hex;
      }
    });

    this.colorInput = header.createEl("input", {
      attr: { type: "color", title: t("color.pickFromHash") },
      cls: "mermaid-scribe-color-native",
    });
    this.colorInput.value = this.value;
    this.colorInput.addEventListener("input", () => {
      this.value = this.colorInput.value;
      this.alpha = undefined;
      this.previewEl.style.backgroundColor = this.value;
      this.inputEl.value = this.value;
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
            const parsed = parseColorInput(this.inputEl.value);
            if (!parsed) {
              new Notice(t("color.invalid"));
              return;
            }
            this.confirmed = true;
            this.close();
            this.onChoose(parsed.hex, parsed.alpha);
          }),
      );
  }

  private setValue(hex: string): void {
    this.value = hex;
    this.alpha = undefined;
    this.previewEl.style.backgroundColor = hex;
    this.colorInput.value = hex;
    this.inputEl.value = hex;
  }

  onClose(): void {
    this.contentEl.empty();
    if (!this.confirmed) {
      this.onCancel?.();
    }
  }
}
