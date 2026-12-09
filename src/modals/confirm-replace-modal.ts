import { App, Modal, Setting } from "obsidian";
import { t } from "../i18n";

export class ConfirmReplaceModal extends Modal {
  private confirmed = false;

  constructor(
    app: App,
    private readonly typeLabel: string,
    private readonly onConfirm: () => void,
    private readonly onCancel?: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: t("confirm.title") });
    contentEl.createEl("p", {
      text: t("confirm.body", { type: this.typeLabel }),
    });

    new Setting(contentEl)
      .addButton((button) =>
        button.setButtonText(t("confirm.cancel")).onClick(() => this.close()),
      )
      .addButton((button) => {
        button.setButtonText(t("confirm.replace"));
        if (typeof button.setDestructive === "function") {
          button.setDestructive();
        } else {
          button.setWarning();
        }
        button.onClick(() => {
          this.confirmed = true;
          this.close();
        });
      });
  }

  onClose(): void {
    this.contentEl.empty();
    if (this.confirmed) {
      this.onConfirm();
    } else {
      this.onCancel?.();
    }
  }
}
