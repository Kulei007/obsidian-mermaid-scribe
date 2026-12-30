import { App, PluginSettingTab, SettingDefinitionItem } from "obsidian";
import type MermaidScribePlugin from "./main";
import { DIAGRAM_TEMPLATES } from "./templates";
import { isMermaidParserAvailable } from "./editor/mermaid-diagnostics";
import { t, templateLabel } from "./i18n";
import type { CopyFormat } from "./utils/copy-format";

export interface MermaidScribeSettings {
  takeOverMmdExtensions: boolean;
  previewDebounceMs: number;
  defaultDiagramType: string;
  mdHighlightingEnabled: boolean;
  mdCompletionEnabled: boolean;
  diagramThemeSource: "obsidian" | "frontmatter";
  diagramAlignment: "left" | "center" | "right";
  mmdSplitRatio: number;
  lastSeenVersion: string;
  lastCopyFormat: CopyFormat;
}

export const DEFAULT_SETTINGS: MermaidScribeSettings = {
  takeOverMmdExtensions: true,
  previewDebounceMs: 250,
  defaultDiagramType: "flowchart TD",
  mdHighlightingEnabled: true,
  mdCompletionEnabled: true,
  diagramThemeSource: "obsidian",
  diagramAlignment: "left",
  mmdSplitRatio: 0.5,
  lastSeenVersion: "",
  lastCopyFormat: "png",
};

export class MermaidScribeSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: MermaidScribePlugin,
  ) {
    super(app, plugin);
  }

  private statusText(): string {
    const active = this.plugin.isTakingOverMmdExtensions;
    const wanted = this.plugin.settings.takeOverMmdExtensions;
    let status = active
      ? t("settings.status.active")
      : t("settings.status.inactive");
    if (active !== wanted) {
      status += t("settings.status.reloadHint");
    }
    return status;
  }

  /**
   * Declarative definitions (Obsidian 1.13+): makes the settings searchable
   * in the app's settings search. `display()` is kept for older versions.
   */
  getSettingDefinitions(): SettingDefinitionItem[] {
    const templateOptions: Record<string, string> = {};
    for (const template of DIAGRAM_TEMPLATES) {
      templateOptions[template.header] =
        `${templateLabel(template)} (${template.header})`;
    }

    return [
      {
        name: t("settings.takeOver.name"),
        desc: t("settings.takeOver.desc"),
        control: { type: "toggle", key: "takeOverMmdExtensions" },
      },
      { name: t("settings.status.name"), desc: this.statusText() },
      {
        type: "group",
        heading: t("settings.group.preview"),
        items: [
          {
            name: t("settings.debounce.name"),
            desc: t("settings.debounce.desc"),
            control: {
              type: "slider",
              key: "previewDebounceMs",
              min: 0,
              max: 1000,
              step: 50,
              displayFormat: (value) => `${value} ms`,
            },
          },
          {
            name: t("settings.defaultType.name"),
            desc: t("settings.defaultType.desc"),
            control: {
              type: "dropdown",
              key: "defaultDiagramType",
              options: templateOptions,
            },
          },
          {
            name: t("settings.themeSource.name"),
            desc: t("settings.themeSource.desc"),
            control: {
              type: "dropdown",
              key: "diagramThemeSource",
              options: {
                obsidian: t("settings.themeSource.obsidian"),
                frontmatter: t("settings.themeSource.frontmatter"),
              },
            },
          },
          {
            name: t("settings.alignment.name"),
            desc: t("settings.alignment.desc"),
            control: {
              type: "dropdown",
              key: "diagramAlignment",
              options: {
                left: t("settings.alignment.left"),
                center: t("settings.alignment.center"),
                right: t("settings.alignment.right"),
              },
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("settings.group.markdownEditor"),
        items: [
          {
            name: t("settings.mdHighlight.name"),
            desc: t("settings.mdHighlight.desc"),
            control: { type: "toggle", key: "mdHighlightingEnabled" },
          },
          {
            name: t("settings.mdCompletion.name"),
            desc: t("settings.mdCompletion.desc"),
            control: { type: "toggle", key: "mdCompletionEnabled" },
          },
        ],
      },
      {
        type: "group",
        heading: t("settings.group.diagnostics"),
        items: [
          {
            name: t("settings.diagnostics.name"),
            desc: isMermaidParserAvailable()
              ? t("settings.diagnostics.available")
              : t("settings.diagnostics.unavailable"),
          },
        ],
      },
      {
        type: "group",
        heading: t("settings.group.maintenance"),
        items: [
          {
            name: t("settings.reload.name"),
            desc: t("settings.reload.desc"),
            render: (setting) => {
              setting.addButton((button) =>
                button
                  .setButtonText(t("settings.reload.button"))
                  .setCta()
                  .onClick(() => void this.plugin.reloadPlugin()),
              );
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("settings.group.updates"),
        items: [
          {
            name: t("settings.version.name"),
            render: (setting) => {
              setting.settingEl.addClass("mermaid-scribe-version-setting");
              setting.controlEl.createSpan({
                cls: "mermaid-scribe-version-value",
                text: this.plugin.manifest.version,
              });
            },
          },
          {
            name: t("settings.updates.name"),
            desc: t("settings.updates.desc"),
            render: (setting) => {
              setting.addButton((button) =>
                button
                  .setButtonText(t("settings.updates.button"))
                  .onClick(() => this.plugin.openRecentReleaseNotes()),
              );
            },
          },
        ],
      },
    ];
  }

  /**
   * Persists declarative-control changes (1.13+). Routes the settings that
   * have runtime side effects through the plugin methods.
   */
  async setControlValue(key: string, value: unknown): Promise<void> {
    if (key === "takeOverMmdExtensions") {
      await this.plugin.updateTakeOverMmdExtensions(Boolean(value));
      this.update();
      return;
    }

    if (key === "diagramThemeSource") {
      this.plugin.settings.diagramThemeSource =
        value === "frontmatter" ? "frontmatter" : "obsidian";
    } else if (key === "diagramAlignment") {
      this.plugin.settings.diagramAlignment =
        value === "center" || value === "right" ? value : "left";
    } else {
      const settings = this.plugin.settings as unknown as Record<string, unknown>;
      settings[key] = value;
    }
    await this.plugin.saveSettings();
    if (key === "diagramThemeSource") {
      this.plugin.refreshMmdPreviews();
    } else if (key === "diagramAlignment") {
      this.plugin.applyAlignmentToOpenContent();
    }
  }

}
