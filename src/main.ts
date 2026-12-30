import {
  Editor,
  Menu,
  Notice,
  Plugin,
  TAbstractFile,
  TFile,
  TFolder,
  normalizePath,
} from "obsidian";
import { MmdView, VIEW_TYPE_MMD } from "./views/mmd-view";
import { DiagramTypeModal } from "./modals/diagram-type-modal";
import { ColorPickerModal } from "./modals/color-picker-modal";
import { WhatsNewModal } from "./modals/whats-new-modal";
import {
  buildMermaidBlock,
  DiagramTemplate,
  DIAGRAM_TEMPLATES,
  findTemplateByHeader,
} from "./templates";
import { mdMermaidSupport } from "./editor/md-mermaid";
import { mdMermaidClipboardNormalization } from "./editor/mermaid-clipboard";
import { MermaidEditorSuggest } from "./editor/mermaid-editor-suggest";
import { mdColorKeymap } from "./editor/color-keymap";
import { mdColorSwatches } from "./editor/color-swatches";
import { mdBlockEditorUi } from "./editor/md-block-ui";
import {
  createFrontmatterInputSupport,
  createFrontmatterIndentNormalizer,
  createFrontmatterTypingMenu,
} from "./editor/frontmatter-tab";
import {
  closeFrontmatterMenu,
  floatingMenuTypingFilter,
} from "./editor/frontmatter-menu";
import { createCodeCompletionKeys } from "./editor/code-completion-keys";
import { snippetViewTracker } from "./editor/snippets";
import { isInMermaidContent } from "./editor/mermaid-fence";
import { renderMermaidInto } from "./rendering/diagram-render";
import {
  closeFullscreenDiagram,
  mountFullscreenButton,
} from "./rendering/fullscreen";
import { registerRenderedMermaidFullscreen } from "./rendering/rendered-fullscreen";
import { openFullscreenExport } from "./rendering/fullscreen-export";
import {
  canonicalQuotePrefix,
  scanMermaidFences,
  stripQuotePrefix,
} from "./editor/mermaid-fence";
import {
  findFrontmatterBlock,
  firstHeaderLineAfterFrontmatter,
} from "./analysis/frontmatter";
import {
  DEFAULT_SETTINGS,
  MermaidScribeSettingTab,
  MermaidScribeSettings,
} from "./settings";
import { t } from "./i18n";
import { detectColorFormat, formatColor } from "./colors";
import {
  hydrateCopyFormat,
  normalizeCopyFormat,
  subscribeCopyFormat,
} from "./utils/copy-format";
import { MermaidEmbed } from "./embeds/mmd-embed";
import {
  compareVersions,
  ReleaseNotesQuery,
  UPDATE_NOTICE_DELAY_MS,
} from "./release-notes";
import { UpdateNotesService } from "./update-notes-service";
import { showUpdateNotice } from "./update-notice";
import {
  closeRectBlockInEditor,
  isRectColorOpening,
} from "./editor/rect-block";

const MMD_EXTENSIONS = ["mmd", "mermaid"];

interface ViewRegistryLike {
  unregisterExtensions?: (extensions: string[]) => void;
}

interface PluginManagerLike {
  disablePlugin?: (id: string) => Promise<void>;
  enablePlugin?: (id: string) => Promise<void>;
}

interface EmbedContextLike {
  containerEl?: HTMLElement;
  el?: HTMLElement;
  sourcePath?: string;
}

type EmbedCreatorLike = (context: EmbedContextLike, file: TFile) => MermaidEmbed;

interface EmbedRegistryLike {
  registerExtension?: (extension: string, creator: EmbedCreatorLike) => void;
  registerExtensions?: (extensions: string[], creator: EmbedCreatorLike) => void;
  unregisterExtension?: (extension: string) => void;
  unregisterExtensions?: (extensions: string[]) => void;
}

export default class MermaidScribePlugin extends Plugin {
  settings: MermaidScribeSettings = { ...DEFAULT_SETTINGS };
  /** 代码 / 预览 mode for md mermaid code block editing widgets. */
  mdBlockMode: "code" | "preview" = "code";
  private extensionsRegistered = false;
  private embedRegistry: EmbedRegistryLike | null = null;
  private readonly updateNotes = new UpdateNotesService();
  private unloading = false;

  get isTakingOverMmdExtensions(): boolean {
    return this.extensionsRegistered;
  }

  async onload(): Promise<void> {
    this.unloading = false;
    await this.loadSettings();
    hydrateCopyFormat(this.settings.lastCopyFormat);
    this.register(
      subscribeCopyFormat((format) => {
        if (this.settings.lastCopyFormat === format) return;
        this.settings.lastCopyFormat = format;
        void this.saveSettings();
      }),
    );
    this.applyAlignmentToOpenContent();

    this.registerView(VIEW_TYPE_MMD, (leaf) => new MmdView(leaf, this));
    if (this.settings.takeOverMmdExtensions) {
      this.registerMmdExtensions();
    }

    this.addSettingTab(new MermaidScribeSettingTab(this.app, this));

    // Markdown editor enhancements are scoped to ```mermaid fences only.
    this.registerEditorExtension(mdMermaidSupport(() => this.settings));
    this.registerEditorExtension(mdMermaidClipboardNormalization());
    this.registerEditorExtension(mdBlockEditorUi(this));
    this.registerEditorExtension(mdColorKeymap(this));
    this.registerEditorExtension(mdColorSwatches(this.app));
    this.registerEditorExtension(
      createFrontmatterInputSupport(
        (view, pos) => isInMermaidContent(view.state, pos),
        true,
        () => this.settings.mdCompletionEnabled,
        this.app,
      ),
    );
    this.registerEditorExtension(
      createFrontmatterIndentNormalizer(
        (view, pos) => isInMermaidContent(view.state, pos),
        true,
      ),
    );
    this.registerEditorExtension(
      createFrontmatterTypingMenu(
        (view, pos) => isInMermaidContent(view.state, pos),
        true,
        () => this.settings.mdCompletionEnabled,
        this.app,
      ),
    );
    this.registerEditorExtension(floatingMenuTypingFilter());
    this.registerEditorExtension(
      createCodeCompletionKeys(
        this.app,
        (view, pos) => isInMermaidContent(view.state, pos),
        true,
        () => this.settings.mdCompletionEnabled,
      ),
    );
    this.registerEditorExtension(snippetViewTracker());
    this.registerEditorSuggest(new MermaidEditorSuggest(this));
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        closeFrontmatterMenu();
      }),
    );

    this.registerMmdEmbeds();
    registerRenderedMermaidFullscreen(this);

    this.addCommand({
      id: "insert-mermaid-diagram",
      name: t("command.insertDiagram"),
      editorCallback: (editor) => this.insertDiagram(editor),
    });

    this.addCommand({
      id: "new-mermaid-file",
      name: t("command.newFile"),
      callback: () => void this.createMermaidFile(),
    });

    this.addCommand({
      id: "change-mermaid-type",
      name: t("command.changeType"),
      editorCallback: (editor) => this.changeType(editor),
    });

    this.addCommand({
      id: "insert-mermaid-color",
      name: t("command.insertColor"),
      editorCallback: (editor) => this.insertColor(editor),
    });

    this.addRibbonIcon("git-branch", t("ribbon.newFile"), () => {
      void this.createMermaidFile();
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu: Menu, file) => {
        const folder = this.resolveMenuFolder(file);
        if (folder === null) return;
        menu.addItem((item) =>
          item
            .setTitle(t("fileMenu.newMermaid"))
            .setIcon("git-branch")
            .setSection("action-primary")
            .onClick(() => void this.createMermaidFile(folder)),
        );
      }),
    );

    this.scheduleUpdateNoticeCheck();
  }

  private resolveMenuFolder(file: TAbstractFile): string | null {
    if (file instanceof TFolder) {
      return file.isRoot() ? "" : file.path;
    }
    return null;
  }

  onunload(): void {
    this.unloading = true;
    closeFullscreenDiagram();
    this.clearAlignmentClasses();
    if (this.embedRegistry) {
      try {
        if (typeof this.embedRegistry.unregisterExtensions === "function") {
          this.embedRegistry.unregisterExtensions(MMD_EXTENSIONS);
        } else if (typeof this.embedRegistry.unregisterExtension === "function") {
          for (const extension of MMD_EXTENSIONS) {
            this.embedRegistry.unregisterExtension(extension);
          }
        }
      } catch {
        // Ignore unregister failures on shutdown.
      }
      this.embedRegistry = null;
    }
  }

  async loadSettings(): Promise<void> {
    const data = (await this.loadData()) as Partial<MermaidScribeSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data ?? {});
    if (!["left", "center", "right"].includes(this.settings.diagramAlignment)) {
      this.settings.diagramAlignment = "left";
    }
    if (typeof this.settings.lastSeenVersion !== "string") {
      this.settings.lastSeenVersion = "";
    }
    this.settings.lastCopyFormat = normalizeCopyFormat(
      this.settings.lastCopyFormat,
    );
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /** Opens release notes loaded from GitHub only when the user asks for them. */
  openWhatsNew(query: ReleaseNotesQuery): void {
    new WhatsNewModal(
      this.app,
      this.updateNotes,
      query,
      this.manifest.version,
    ).open();
  }

  openRecentReleaseNotes(): void {
    this.openWhatsNew({ kind: "recent" });
  }

  private scheduleUpdateNoticeCheck(): void {
    this.app.workspace.onLayoutReady(() => {
      if (this.unloading) return;
      const timer = window.setTimeout(() => {
        if (!this.unloading) void this.checkForUpdateNotice();
      }, UPDATE_NOTICE_DELAY_MS);
      this.register(() => window.clearTimeout(timer));
    });
  }

  private async checkForUpdateNotice(): Promise<void> {
    const currentVersion = this.manifest.version;
    const previousVersion = this.settings.lastSeenVersion;
    if (!previousVersion) {
      await this.rememberCurrentVersion(currentVersion);
      return;
    }

    const comparison = compareVersions(currentVersion, previousVersion);
    if (comparison === null || comparison <= 0) {
      if (previousVersion !== currentVersion) {
        await this.rememberCurrentVersion(currentVersion);
      }
      return;
    }

    await this.rememberCurrentVersion(currentVersion);
    if (this.unloading) return;
    showUpdateNotice(this, currentVersion, () => {
      this.openWhatsNew({
        kind: "updated",
        fromVersion: previousVersion,
        throughVersion: currentVersion,
      });
    });
  }

  private async rememberCurrentVersion(version: string): Promise<void> {
    this.settings.lastSeenVersion = version;
    try {
      await this.saveSettings();
    } catch (error) {
      console.error("Mermaid Scribe: failed to save last seen version", error);
    }
  }

  /** Re-renders open `.mmd` previews (e.g. after theme source changes). */
  refreshMmdPreviews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_MMD)) {
      const view = leaf.view;
      if (view instanceof MmdView) {
        view.refreshPreview();
      }
    }
  }

  /** CSS class applied to rendered Markdown blocks/embeds for alignment. */
  alignmentClass(): string {
    return `mermaid-scribe-align-${this.settings.diagramAlignment}`;
  }

  private alignmentDocuments(): Document[] {
    const docs = new Set<Document>();
    docs.add(activeDocument);
    this.app.workspace.iterateAllLeaves((leaf) => {
      const doc = leaf.view?.containerEl?.ownerDocument;
      if (doc) docs.add(doc);
    });
    return Array.from(docs);
  }

  /** Updates alignment classes on already rendered blocks and embeds. */
  applyAlignmentToOpenContent(): void {
    const alignment = this.alignmentClass();
    for (const doc of this.alignmentDocuments()) {
      const body = doc.body;
      body.classList.remove(
        "mermaid-scribe-align-left",
        "mermaid-scribe-align-center",
        "mermaid-scribe-align-right",
      );
      body.classList.add(alignment);
      doc
        .querySelectorAll<HTMLElement>(".mermaid-scribe-embed-content")
        .forEach((element) => {
          element.classList.remove(
            "mermaid-scribe-align-left",
            "mermaid-scribe-align-center",
            "mermaid-scribe-align-right",
          );
          element.classList.add(alignment);
        });
    }
  }

  private clearAlignmentClasses(): void {
    for (const doc of this.alignmentDocuments()) {
      doc.body.classList.remove(
        "mermaid-scribe-align-left",
        "mermaid-scribe-align-center",
        "mermaid-scribe-align-right",
      );
      doc
        .querySelectorAll<HTMLElement>(".mermaid-scribe-embed-content")
        .forEach((element) => {
          element.classList.remove(
            "mermaid-scribe-align-left",
            "mermaid-scribe-align-center",
            "mermaid-scribe-align-right",
          );
        });
    }
  }

  async updateTakeOverMmdExtensions(value: boolean): Promise<void> {
    this.settings.takeOverMmdExtensions = value;
    await this.saveSettings();
    this.applyTakeOverMmdExtensions(value);
  }

  async reloadPlugin(): Promise<void> {
    // Reloading only this plugin while its own settings tab is open leaves
    // the settings page on a destroyed tab (blank). Reload the whole app
    // through the core command instead; fall back to a plugin-only reload.
    const commands = (
      this.app as unknown as {
        commands?: { executeCommandById?: (id: string) => boolean };
      }
    ).commands;
    if (commands?.executeCommandById?.("app:reload")) {
      return;
    }

    const manager = (this.app as unknown as { plugins?: PluginManagerLike }).plugins;
    if (!manager?.disablePlugin || !manager?.enablePlugin) {
      new Notice(t("notice.reloadUnavailable"));
      return;
    }

    try {
      await manager.disablePlugin(this.manifest.id);
      await manager.enablePlugin(this.manifest.id);
    } catch (error) {
      console.error("Mermaid Scribe: failed to reload the plugin", error);
      new Notice(t("notice.reloadFailed"));
    }
  }

  private registerMmdExtensions(): void {
    if (this.extensionsRegistered) return;
    this.registerExtensions(MMD_EXTENSIONS, VIEW_TYPE_MMD);
    this.extensionsRegistered = true;
  }

  private applyTakeOverMmdExtensions(enabled: boolean): void {
    if (enabled) {
      if (this.extensionsRegistered) return;
      this.registerMmdExtensions();
      new Notice(t("notice.takeOverEnabled"));
      return;
    }

    if (!this.extensionsRegistered) return;

    const registry = (this.app as unknown as { viewRegistry?: ViewRegistryLike })
      .viewRegistry;
    if (!registry?.unregisterExtensions) {
      new Notice(t("notice.takeOverCannotRelease"));
      return;
    }

    try {
      registry.unregisterExtensions(MMD_EXTENSIONS);
      this.extensionsRegistered = false;
      new Notice(t("notice.takeOverDisabled"));
    } catch (error) {
      console.error("Mermaid Scribe: failed to unregister extensions", error);
      new Notice(t("notice.takeOverReleaseFailed"));
    }
  }

  private registerMmdEmbeds(): void {
    const registry = (this.app as unknown as { embedRegistry?: EmbedRegistryLike })
      .embedRegistry;

    const creator: EmbedCreatorLike = (context, file) => {
      const containerEl = context.containerEl ?? context.el;
      if (!containerEl) {
        throw new Error("Mermaid Scribe: embed container is unavailable.");
      }
      containerEl.dataset.mermaidScribe = "done";
      return new MermaidEmbed(this, containerEl, file);
    };

    if (registry) {
      try {
        if (typeof registry.registerExtensions === "function") {
          try {
            registry.unregisterExtensions?.(MMD_EXTENSIONS);
          } catch {
            // Ignore stale registrations from a previous session.
          }
          registry.registerExtensions(MMD_EXTENSIONS, creator);
          this.embedRegistry = registry;
        } else if (typeof registry.registerExtension === "function") {
          for (const extension of MMD_EXTENSIONS) {
            try {
              registry.unregisterExtension?.(extension);
            } catch {
              // Ignore stale registrations from a previous session.
            }
            registry.registerExtension(extension, creator);
          }
          this.embedRegistry = registry;
        }
      } catch (error) {
        console.error("Mermaid Scribe: failed to register embed extensions", error);
        this.embedRegistry = null;
      }
    }

    // Safety net for reading view; also the only path on Obsidian versions
    // without the embed registry. Obsidian's generic embed fallback may
    // overwrite post-processor output, so the registry path above is primary.
    this.registerMarkdownPostProcessor(async (el, ctx) => {
      const embeds = Array.from(
        el.querySelectorAll<HTMLElement>(".internal-embed"),
      );

      for (const embed of embeds) {
        const rawSrc =
          embed.getAttribute("src") ??
          embed.getAttribute("data-src") ??
          embed.getAttribute("alt") ??
          "";
        const linkpath = rawSrc.split("#")[0].split("|")[0].trim();
        if (!/\.(mmd|mermaid)$/i.test(linkpath)) continue;
        if (embed.dataset.mermaidScribe === "done") continue;
        if (embed.querySelector(".mermaid-scribe-embed-content")) continue;
        embed.dataset.mermaidScribe = "done";

        embed.empty();
        embed.addClass("mermaid-scribe-embed");
        const container = embed.createDiv({
          cls: `mermaid-scribe-embed-content ${this.alignmentClass()}`,
        });

        const file = this.app.metadataCache.getFirstLinkpathDest(
          linkpath,
          ctx.sourcePath,
        );
        if (!file) {
          container.createDiv({
            cls: "mermaid-scribe-error",
            text: t("embed.missing", { path: linkpath }),
          });
          continue;
        }

        try {
          const data = await this.app.vault.cachedRead(file);
          if (!data.trim()) {
            container.createDiv({
              cls: "mermaid-scribe-embed-empty",
              text: t("embed.empty"),
            });
            continue;
          }
          await renderMermaidInto(
            this,
            container,
            data.trim(),
            file.path,
            this,
          );
          if (container.querySelector("svg")) {
            mountFullscreenButton(
              embed,
              () => container.querySelector("svg"),
              file.basename,
              (svg) => openFullscreenExport(this.app, svg, file),
            );
          }
        } catch (error) {
          container.empty();
          container.createDiv({
            cls: "mermaid-scribe-error",
            text: String(error),
          });
        }
      }
    });
  }

  private getDefaultTemplate(): DiagramTemplate {
    return (
      findTemplateByHeader(this.settings.defaultDiagramType) ??
      DIAGRAM_TEMPLATES[0]
    );
  }

  private insertDiagram(editor: Editor): void {
    new DiagramTypeModal(
      this.app,
      (template) => {
        editor.replaceSelection(buildMermaidBlock(template));
      },
      this.settings.defaultDiagramType,
    ).open();
  }

  private async createMermaidFile(targetFolder?: string): Promise<void> {
    let folder = targetFolder;
    if (folder === undefined) {
      const activeFile = this.app.workspace.getActiveFile();
      const parentPath = activeFile?.parent?.path;
      folder = parentPath && parentPath !== "/" ? parentPath : "";
    }
    const base = "Untitled Mermaid";

    let path = normalizePath(folder ? `${folder}/${base}.mmd` : `${base}.mmd`);
    let index = 1;
    while (this.app.vault.getAbstractFileByPath(path)) {
      const name = `${base} ${index}.mmd`;
      path = normalizePath(folder ? `${folder}/${name}` : name);
      index++;
    }

    const template = this.getDefaultTemplate();
    const content = [template.header, ...template.body.split("\n")].join("\n");

    const file = await this.app.vault.create(path, content);
    await this.app.workspace.getLeaf(true).openFile(file);
  }

  private getEditorLines(editor: Editor): string[] {
    return Array.from({ length: editor.lineCount() }, (_, index) =>
      editor.getLine(index),
    );
  }

  private insertColor(editor: Editor): void {
    const lines = this.getEditorLines(editor);
    const cursor = editor.getCursor();
    const fence = scanMermaidFences(lines).find(
      (item) =>
        cursor.line >= item.contentStartLine &&
        cursor.line <= item.contentEndLine,
    );
    if (!fence) {
      new Notice(t("notice.colorOutsideFence"));
      return;
    }

    const before = editor.getLine(cursor.line).slice(0, cursor.ch);
    const format = detectColorFormat(before);
    const finishRect = isRectColorOpening(before);

    new ColorPickerModal(this.app, editor.getSelection(), (hex, alpha) => {
      const effective = alpha !== undefined && alpha < 1 ? "rgba" : format;
      editor.replaceSelection(formatColor(hex, effective, alpha ?? 1));
      if (finishRect) closeRectBlockInEditor(editor);
    }).open();
  }

  private changeType(editor: Editor): void {
    const lines = this.getEditorLines(editor);
    const cursorLine = editor.getCursor().line;
    const fence = scanMermaidFences(lines).find(
      (item) => cursorLine >= item.startLine && cursorLine <= item.endLine,
    );

    if (!fence) {
      new DiagramTypeModal(
        this.app,
        (template) => {
          editor.replaceSelection(buildMermaidBlock(template));
        },
        this.settings.defaultDiagramType,
      ).open();
      return;
    }

    if (fence.contentStartLine > fence.contentEndLine) {
      const quotePrefix = canonicalQuotePrefix(fence.quoteDepth);
      new DiagramTypeModal(
        this.app,
        (template) => {
          const block = [template.header, ...template.body.split("\n")]
            .map((line) =>
              line.length > 0 ? `${quotePrefix}${line}` : quotePrefix.trimEnd(),
            )
            .join("\n");
          editor.replaceRange(`${block}\n`, {
            line: fence.contentStartLine,
            ch: 0,
          });
        },
        this.settings.defaultDiagramType,
      ).open();
      return;
    }

    const contentLines = lines.slice(
      fence.contentStartLine,
      fence.contentEndLine + 1,
    );
    const getContentLine = (index: number) => contentLines[index] ?? "";
    const block = findFrontmatterBlock(
      getContentLine,
      contentLines.length - 1,
    );
    const localHeader = firstHeaderLineAfterFrontmatter(
      getContentLine,
      contentLines.length - 1,
    );
    const headerLineNo =
      localHeader >= 0 ? fence.contentStartLine + localHeader : -1;

    new DiagramTypeModal(
      this.app,
      (template) => {
        if (headerLineNo < 0) {
          new Notice(t("notice.headerInserted"));
          const insertLine = Math.min(
            fence.contentStartLine +
              (block ? (block.end ?? contentLines.length - 1) + 1 : 0),
            fence.endLine,
          );
          editor.replaceRange(
            `${canonicalQuotePrefix(fence.quoteDepth)}${template.header}\n`,
            { line: insertLine, ch: 0 },
          );
          return;
        }

        const headerLine = lines[headerLineNo] ?? "";
        const { prefix, rest } = stripQuotePrefix(headerLine, fence.quoteDepth);
        const indent = rest.match(/^[ \t]*/)?.[0] ?? "";
        const headerStart = prefix.length + indent.length;

        if (!findTemplateByHeader(rest)) {
          new Notice(t("notice.headerInserted"));
          editor.replaceRange(`${prefix}${template.header}\n`, {
            line: headerLineNo,
            ch: 0,
          });
          return;
        }

        editor.replaceRange(
          template.header,
          { line: headerLineNo, ch: headerStart },
          { line: headerLineNo, ch: headerLine.length },
        );
      },
      this.settings.defaultDiagramType,
    ).open();
  }
}
