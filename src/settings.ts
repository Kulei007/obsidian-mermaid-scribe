import { App, PluginSettingTab, Setting } from "obsidian";
import type MermaidScribePlugin from "./main";
import { DIAGRAM_TEMPLATES } from "./templates";
import { isMermaidParserAvailable } from "./editor/mermaid-diagnostics";
import { t, templateLabel } from "./i18n";

export interface MermaidScribeSettings {
  takeOverMmdExtensions: boolean;
  previewDebounceMs: number;
  defaultDiagramType: string;
  mdHighlightingEnabled: boolean;
  mdCompletionEnabled: boolean;
  diagramThemeSource: "obsidian" | "frontmatter";
}

export const DEFAULT_SETTINGS: MermaidScribeSettings = {
  takeOverMmdExtensions: true,
  previewDebounceMs: 250,
  defaultDiagramType: "flowchart TD",
  mdHighlightingEnabled: true,
  mdCompletionEnabled: true,
  diagramThemeSource: "obsidian",
};

export class MermaidScribeSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: MermaidScribePlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName(t("settings.takeOver.name"))
      .setDesc(t("settings.takeOver.desc"))
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.takeOverMmdExtensions)
          .onChange(async (value) => {
            await this.plugin.updateTakeOverMmdExtensions(value);
            this.display();
          }),
      );

    const active = this.plugin.isTakingOverMmdExtensions;
    const wanted = this.plugin.settings.takeOverMmdExtensions;
    let status = active
      ? t("settings.status.active")
      : t("settings.status.inactive");
    if (active !== wanted) {
      status += t("settings.status.reloadHint");
    }

    new Setting(containerEl)
      .setName(t("settings.status.name"))
      .setDesc(status);

    new Setting(containerEl)
      .setName(t("settings.group.preview"))
      .setHeading();

    new Setting(containerEl)
      .setName(t("settings.debounce.name"))
      .setDesc(t("settings.debounce.desc"))
      .addSlider((slider) =>
        slider
          .setLimits(0, 1000, 50)
          .setValue(this.plugin.settings.previewDebounceMs)
          .setDynamicTooltip()
          .onChange(async (value) => {
            this.plugin.settings.previewDebounceMs = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName(t("settings.defaultType.name"))
      .setDesc(t("settings.defaultType.desc"))
      .addDropdown((dropdown) => {
        for (const template of DIAGRAM_TEMPLATES) {
          dropdown.addOption(
            template.header,
            `${templateLabel(template)} (${template.header})`,
          );
        }
        dropdown
          .setValue(this.plugin.settings.defaultDiagramType)
          .onChange(async (value) => {
            this.plugin.settings.defaultDiagramType = value;
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName(t("settings.themeSource.name"))
      .setDesc(t("settings.themeSource.desc"))
      .addDropdown((dropdown) => {
        dropdown.addOption(
          "obsidian",
          t("settings.themeSource.obsidian"),
        );
        dropdown.addOption(
          "frontmatter",
          t("settings.themeSource.frontmatter"),
        );
        dropdown
          .setValue(this.plugin.settings.diagramThemeSource)
          .onChange(async (value) => {
            this.plugin.settings.diagramThemeSource =
              value === "frontmatter" ? "frontmatter" : "obsidian";
            await this.plugin.saveSettings();
            this.plugin.refreshMmdPreviews();
          });
      });

    new Setting(containerEl)
      .setName(t("settings.group.markdownEditor"))
      .setHeading();

    new Setting(containerEl)
      .setName(t("settings.mdHighlight.name"))
      .setDesc(t("settings.mdHighlight.desc"))
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.mdHighlightingEnabled)
          .onChange(async (value) => {
            this.plugin.settings.mdHighlightingEnabled = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName(t("settings.mdCompletion.name"))
      .setDesc(t("settings.mdCompletion.desc"))
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.mdCompletionEnabled)
          .onChange(async (value) => {
            this.plugin.settings.mdCompletionEnabled = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName(t("settings.group.diagnostics"))
      .setHeading();

    new Setting(containerEl)
      .setName(t("settings.diagnostics.name"))
      .setDesc(
        isMermaidParserAvailable()
          ? t("settings.diagnostics.available")
          : t("settings.diagnostics.unavailable"),
      );

    new Setting(containerEl)
      .setName(t("settings.group.maintenance"))
      .setHeading();

    new Setting(containerEl)
      .setName(t("settings.reload.name"))
      .setDesc(t("settings.reload.desc"))
      .addButton((button) =>
        button
          .setButtonText(t("settings.reload.button"))
          .setCta()
          .onClick(() => void this.plugin.reloadPlugin()),
      );
  }
}
