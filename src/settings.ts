import { App, PluginSettingTab, Setting } from "obsidian";
import type MermaidScribePlugin from "./main";
import { DIAGRAM_TEMPLATES } from "./templates";
import { isMermaidParserAvailable } from "./editor/mermaid-diagnostics";

export interface MermaidScribeSettings {
  takeOverMmdExtensions: boolean;
  previewDebounceMs: number;
  defaultDiagramType: string;
  mdHighlightingEnabled: boolean;
  mdCompletionEnabled: boolean;
}

export const DEFAULT_SETTINGS: MermaidScribeSettings = {
  takeOverMmdExtensions: true,
  previewDebounceMs: 250,
  defaultDiagramType: "flowchart TD",
  mdHighlightingEnabled: true,
  mdCompletionEnabled: true,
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

    containerEl.createEl("h2", { text: "Mermaid Scribe" });

    new Setting(containerEl)
      .setName("Take over .mmd and .mermaid files")
      .setDesc(
        "Open .mmd and .mermaid files in Mermaid Scribe's split editor. " +
          "Turn this off if another Mermaid plugin should handle these files.",
      )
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
      ? "Mermaid Scribe currently handles .mmd and .mermaid files."
      : "Mermaid Scribe currently does not handle .mmd or .mermaid files.";
    if (active !== wanted) {
      status += " Reload the plugin to apply the pending change.";
    }

    new Setting(containerEl)
      .setName("Extension status")
      .setDesc(status);

    new Setting(containerEl)
      .setName("Preview debounce")
      .setDesc(
        "Delay before re-rendering the preview after you stop typing, in milliseconds.",
      )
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
      .setName("Default diagram type")
      .setDesc(
        "Used for new Mermaid files and preselected when inserting a diagram.",
      )
      .addDropdown((dropdown) => {
        for (const template of DIAGRAM_TEMPLATES) {
          dropdown.addOption(
            template.header,
            `${template.label} (${template.header})`,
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
      .setName("Highlight mermaid blocks in Markdown")
      .setDesc("Applies to open notes after the next edit.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.mdHighlightingEnabled)
          .onChange(async (value) => {
            this.plugin.settings.mdHighlightingEnabled = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Complete mermaid blocks in Markdown")
      .setDesc("Applies to open notes after the next edit.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.mdCompletionEnabled)
          .onChange(async (value) => {
            this.plugin.settings.mdCompletionEnabled = value;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Syntax diagnostics")
      .setDesc(
        isMermaidParserAvailable()
          ? "Parsing uses the Mermaid library bundled with Obsidian."
          : "Obsidian's Mermaid parser is not available; only preview errors are shown.",
      );

    new Setting(containerEl)
      .setName("Reload Mermaid Scribe")
      .setDesc(
        "Apply extension ownership changes, or hand the extensions back to another plugin.",
      )
      .addButton((button) =>
        button
          .setButtonText("Reload")
          .setCta()
          .onClick(() => void this.plugin.reloadPlugin()),
      );
  }
}
