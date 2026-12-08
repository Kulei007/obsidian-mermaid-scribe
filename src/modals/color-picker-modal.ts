import { App, Modal, Notice, Setting } from "obsidian";
import { t } from "../i18n";
import { normalizeHex, PRESET_COLORS } from "../colors";

export class ColorPickerModal extends Modal {
  private value: string;
  private colorInput!: HTMLInputElement;
  private hexInput!: HTMLInputElement;

  constructor(
    app: App,
    initial: string | undefined,
    private readonly onChoose: (hex: string) => void,
  ) {
    super(app);
    this.value = normalizeHex(initial ?? "") ?? "#e93147";
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: t("color.title") });

    const row = contentEl.createDiv({ cls: "mermaid-scribe-color-row" });
    this.colorInput = row.createEl("input", {
      attr: { type: "color" },
    });
    this.colorInput.value = this.value;
    this.colorInput.addEventListener("input", () => {
      this.value = this.colorInput.value;
      this.hexInput.value = this.value;
    });

    this.hexInput = row.createEl("input", {
      attr: { type: "text", spellcheck: "false" },
      cls: "mermaid-scribe-color-hex",
    });
    this.hexInput.value = this.value;
    this.hexInput.addEventListener("input", () => {
      const normalized = normalizeHex(this.hexInput.value);
      if (normalized) {
        this.value = normalized;
        this.colorInput.value = normalized;
      }
    });

    const presets = contentEl.createDiv({ cls: "mermaid-scribe-color-presets" });
    for (const preset of PRESET_COLORS) {
      const swatch = presets.createEl("button", {
        cls: "mermaid-scribe-color-swatch",
        attr: { type: "button", "aria-label": preset },
      });
      swatch.style.backgroundColor = preset;
      swatch.addEventListener("click", () => {
        this.value = preset;
        this.colorInput.value = preset;
        this.hexInput.value = preset;
      });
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
            this.close();
            this.onChoose(normalized);
          }),
      );
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
