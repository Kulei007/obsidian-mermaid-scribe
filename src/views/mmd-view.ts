import {
  Notice,
  TextFileView,
  WorkspaceLeaf,
  setIcon,
} from "obsidian";
import { Compartment, EditorState, Extension } from "@codemirror/state";
import {
  foldGutter,
  foldKeymap,
  HighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags } from "@lezer/highlight";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  hoverTooltip,
  keymap,
  lineNumbers,
  ViewUpdate,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { autocompletion, Completion } from "@codemirror/autocomplete";
import {
  flowchart,
  foldByIndent,
  gantt,
  journey,
  mermaid as mermaidLanguage,
  mindmap,
  pie,
  requirement,
  sequence,
} from "codemirror-lang-mermaid";
import { DIAGRAM_TEMPLATES, findTemplateByHeader } from "../templates";
import { createMermaidCompletionSource } from "../editor/mermaid-completion";
import { createColorKeymap } from "../editor/color-keymap";
import { mmdColorSwatches } from "../editor/color-swatches";
import { frontmatterHighlighting } from "../editor/frontmatter-highlight";
import {
  createFrontmatterInputSupport,
  createFrontmatterIndentNormalizer,
  createFrontmatterTypingMenu,
} from "../editor/frontmatter-tab";
import { floatingMenuTypingFilter } from "../editor/frontmatter-menu";
import { snippetViewTracker } from "../editor/snippets";
import { createCodeCompletionKeys } from "../editor/code-completion-keys";
import { nonTextHighlight } from "../editor/nontext-highlight";
import { stateDiagramHighlighting } from "../editor/state-diagram-highlight";
import { mermaidClipboardNormalization } from "../editor/mermaid-clipboard";
import {
  findFrontmatterBlock,
  firstHeaderLineAfterFrontmatter,
} from "../analysis/frontmatter";
import { mermaidDocumentLinter } from "../editor/mermaid-diagnostics";
import { renderMermaidInto } from "../rendering/diagram-render";
import {
  createCopyControl,
  type CopyControlHandle,
} from "../rendering/copy-control";
import { extractSymbols, MermaidSymbol } from "../analysis/symbols";
import { ConfirmReplaceModal } from "../modals/confirm-replace-modal";
import { ExportModal } from "../modals/export-modal";
import {
  defaultPathBesideFile,
  exportDiagram,
} from "../utils/diagram-export";
import { t, templateLabel } from "../i18n";
import type MermaidScribePlugin from "../main";

export const VIEW_TYPE_MMD = "mermaid-scribe-mmd-view";

type ViewMode = "code" | "split" | "preview";

const DEFAULT_SPLIT_RATIO = 0.5;
const MIN_SPLIT_RATIO = 0.2;
const MAX_SPLIT_RATIO = 0.8;

type MermaidLanguageId =
  | "mermaid"
  | "flowchart"
  | "sequence"
  | "mindmap"
  | "pie"
  | "journey"
  | "requirement"
  | "gantt";

const mermaidHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--text-accent)", fontWeight: "600" },
  { tag: tags.controlKeyword, color: "var(--text-accent)", fontWeight: "600" },
  { tag: tags.string, color: "var(--text-success)" },
  { tag: tags.lineComment, color: "var(--text-faint)", fontStyle: "italic" },
  { tag: tags.comment, color: "var(--text-faint)", fontStyle: "italic" },
  { tag: tags.contentSeparator, color: "var(--text-warning)" },
  { tag: tags.operator, color: "var(--text-warning)" },
  { tag: tags.number, color: "var(--text-warning)" },
  { tag: tags.typeName, color: "var(--text-accent)" },
  { tag: tags.modifier, color: "var(--text-muted)" },
  { tag: tags.variableName, color: "var(--text-normal)" },
]);

function diagramHeaderLine(text: string): string {
  const lines = text.split("\n");
  const index = firstHeaderLineAfterFrontmatter(
    (line) => lines[line] ?? "",
    lines.length - 1,
  );
  return index >= 0 ? lines[index] : "";
}

function highlightLabel(text: string, query: string): DocumentFragment {
  const fragment = createFragment();
  const index = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (index < 0) {
    fragment.appendText(text);
    return fragment;
  }
  fragment.appendText(text.slice(0, index));
  fragment.appendChild(
    createSpan({
      cls: "mermaid-scribe-suggest-match",
      text: text.slice(index, index + query.length),
    }),
  );
  fragment.appendText(text.slice(index + query.length));
  return fragment;
}

/** Single-row item DOM shared with the Markdown suggestions (label + name / type). */
function buildCompletionItem(
  completion: Completion,
  state: EditorState,
): HTMLElement {
  const typed = completion as Completion & { name?: string };
  const wrap = createDiv({ cls: "mermaid-scribe-completion-item" });
  const row = wrap.createDiv({ cls: "mermaid-scribe-suggest-row" });
  const label = row.createSpan({ cls: "mermaid-scribe-suggest-label" });

  const selection = state.selection.main;
  const line = state.doc.lineAt(selection.from);
  const before = line.text.slice(0, selection.from - line.from);
  const query = /[\w-]*$/.exec(before)?.[0] ?? "";
  label.appendChild(highlightLabel(typed.displayLabel || typed.label, query));

  if (typed.name) {
    row.createSpan({ cls: "mermaid-scribe-suggest-name", text: typed.name });
  }
  if (typed.detail) {
    wrap.createDiv({ cls: "mermaid-scribe-suggest-type", text: typed.detail });
  }

  return wrap;
}

/**
 * Type-specific Lezer parsers start at line 1 and cannot recover from a
 * leading `--- ... ---` block: the diagram-type line loses its keyword token
 * (sequence) or the whole body goes untokenized (flowchart). The generic
 * parser handles the prefixed block, so use it whenever the block is present.
 */
function languageForDocument(text: string): MermaidLanguageId {
  const lines = text.split("\n");
  const block = findFrontmatterBlock(
    (line) => lines[line] ?? "",
    lines.length - 1,
  );
  if (block) return "mermaid";
  return detectLanguageId(diagramHeaderLine(text));
}

function detectLanguageId(header: string): MermaidLanguageId {
  const normalized = header.trim().toLowerCase();
  if (normalized.startsWith("flowchart") || normalized.startsWith("graph")) {
    return "flowchart";
  }
  if (normalized.startsWith("sequencediagram")) return "sequence";
  if (normalized.startsWith("mindmap")) return "mindmap";
  if (normalized.startsWith("pie")) return "pie";
  if (normalized.startsWith("journey")) return "journey";
  if (normalized.startsWith("requirementdiagram")) return "requirement";
  if (normalized.startsWith("gantt")) return "gantt";
  return "mermaid";
}

function languageSupportFor(id: MermaidLanguageId): Extension {
  switch (id) {
    case "flowchart":
      return flowchart();
    case "sequence":
      return sequence();
    case "mindmap":
      return mindmap();
    case "pie":
      return pie();
    case "journey":
      return journey();
    case "requirement":
      return requirement();
    case "gantt":
      return gantt();
    default:
      return mermaidLanguage();
  }
}

function wordAt(
  lineStart: number,
  text: string,
  pos: number,
): { word: string; from: number; to: number } | null {
  const offset = pos - lineStart;
  for (const match of text.matchAll(/[A-Za-z_][\w-]*/g)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (offset >= start && offset <= end) {
      return { word: match[0], from: lineStart + start, to: lineStart + end };
    }
  }
  return null;
}

export class MmdView extends TextFileView {
  private editorView: EditorView | null = null;
  private previewEl: HTMLElement | null = null;
  private viewportEl: HTMLElement | null = null;
  private previewCanvasEl: HTMLElement | null = null;
  private zoomLabelEl: HTMLElement | null = null;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private viewInitialized = false;
  private diagramWidth = 0;
  private diagramHeight = 0;
  private diagramSvgEl: SVGSVGElement | null = null;
  private selectEl: HTMLSelectElement | null = null;
  private splitEl: HTMLElement | null = null;
  private splitDividerEl: HTMLElement | null = null;
  private splitRatio = DEFAULT_SPLIT_RATIO;
  private resizePointerId: number | null = null;
  private resizeStartX = 0;
  private resizeStartRatio = DEFAULT_SPLIT_RATIO;
  private segEl: HTMLElement | null = null;
  private modeButtons: Array<{ mode: ViewMode; el: HTMLButtonElement }> = [];
  private viewMode: ViewMode = "split";
  private modeSwitching = false;
  private modeSwitchTimer: number | null = null;
  private wrapButtonEl: HTMLButtonElement | null = null;
  private previewCopyControl: CopyControlHandle | null = null;
  private wrapLines = false;
  private readonly wrapCompartment = new Compartment();
  private readonly languageCompartment = new Compartment();
  private languageId: MermaidLanguageId = "mermaid";
  private syncing = false;
  private previewTimer: number | null = null;
  private renderToken = 0;
  private symbolsDoc: string | null = null;
  private symbolsCache: MermaidSymbol[] = [];

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: MermaidScribePlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_MMD;
  }

  getDisplayText(): string {
    return this.file?.basename ?? "Mermaid diagram";
  }

  getIcon(): string {
    return "git-branch";
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("mermaid-scribe-view");

    const toolbar = this.contentEl.createDiv({ cls: "mermaid-scribe-toolbar" });
    this.selectEl = toolbar.createEl("select", { cls: "dropdown" });
    for (const template of DIAGRAM_TEMPLATES) {
      this.selectEl.createEl("option", {
        text: templateLabel(template),
        attr: { value: template.header },
      });
    }
    this.selectEl.addEventListener("change", () => this.onTypeChange());
    this.createViewModeSwitch(toolbar);

    const split = this.contentEl.createDiv({
      cls: "mermaid-scribe-split",
      attr: { "data-mode": this.viewMode },
    });
    this.splitEl = split;
    const editorEl = split.createDiv({ cls: "mermaid-scribe-editor" });

    const divider = split.createDiv({
      cls: "mermaid-scribe-split-divider",
      attr: {
        role: "separator",
        "aria-orientation": "vertical",
        "aria-label": t("split.resize"),
        "aria-valuemin": String(Math.round(MIN_SPLIT_RATIO * 100)),
        "aria-valuemax": String(Math.round(MAX_SPLIT_RATIO * 100)),
        title: t("split.resetHint"),
      },
    });
    this.splitDividerEl = divider;
    this.registerSplitResize(divider);
    this.applySplitRatio(this.plugin.settings.mmdSplitRatio);

    const wrapButton = editorEl.createEl("button", {
      cls: "mermaid-scribe-editor-wrap",
      attr: { type: "button" },
    });
    this.wrapButtonEl = wrapButton;
    setIcon(wrapButton, "wrap-text");
    wrapButton.addEventListener("click", () => this.toggleWrap());
    this.updateWrapButton();

    this.previewEl = split.createDiv({ cls: "mermaid-scribe-preview" });

    // Download sits in the preview's top-left corner as an icon button.
    const downloadWrap = this.previewEl.createDiv({
      cls: "mermaid-scribe-preview-download",
    });
    const downloadButton = downloadWrap.createEl("button", {
      attr: {
        type: "button",
        title: t("toolbar.download"),
        "aria-label": t("toolbar.download"),
      },
    });
    setIcon(downloadButton, "download");
    downloadButton.addEventListener("click", () => this.openExportModal());
    this.previewCopyControl?.destroy();
    this.previewCopyControl = createCopyControl({
      parent: downloadWrap,
      variant: "preview",
      getSvg: () => this.renderSvgForExport(),
    });

    const controls = this.previewEl.createDiv({
      cls: "mermaid-scribe-preview-controls",
    });
    this.zoomLabelEl = controls.createSpan({
      cls: "mermaid-scribe-preview-zoom-label",
      text: "100%",
    });
    const controlButton = (
      icon: string,
      tooltip: string,
      onClick: () => void,
    ) => {
      const button = controls.createEl("button", {
        attr: { type: "button", title: tooltip, "aria-label": tooltip },
      });
      setIcon(button, icon);
      button.addEventListener("click", onClick);
    };
    controlButton("zoom-in", t("preview.zoomIn"), () => this.zoomBy(1.25));
    controlButton("zoom-out", t("preview.zoomOut"), () => this.zoomBy(1 / 1.25));
    // Reset and fit-to-window were duplicates: one button restores the
    // default view (100% or smaller, centred).
    controlButton("rotate-ccw", t("preview.reset"), () => this.fitToWindow());

    this.viewportEl = this.previewEl.createDiv({
      cls: "mermaid-scribe-preview-viewport",
    });
    this.previewCanvasEl = this.viewportEl.createDiv({
      cls: "mermaid-scribe-preview-canvas",
    });
    this.registerPanning(this.viewportEl);
    this.registerWheelZoom(this.viewportEl);

    // Obsidian injects its own interactive zoom overlay next to rendered
    // diagram SVGs (globally, not via the render pipeline). It duplicates our
    // controls and would double-apply zoom, so strip anything that is not the
    // SVG itself from the canvas host.
    const stripInjectedOverlays = () => {
      const canvas = this.previewCanvasEl;
      const svg = this.diagramSvgEl;
      if (!canvas || !svg) return;
      // Walk from the diagram SVG up to the canvas and drop every sibling at
      // each ancestor level: injected zoom widgets can sit next to the SVG
      // inside wrapper elements, not just at the top level.
      let node: Element = svg;
      while (node.parentElement && node.parentElement !== canvas) {
        const parent: Element = node.parentElement;
        for (const child of Array.from(parent.children)) {
          if (child !== node) child.remove();
        }
        node = parent;
      }
      if (node.parentElement === canvas) {
        for (const child of Array.from(canvas.children)) {
          if (child !== node) child.remove();
        }
      }
      // Pele (Obsidian's bundled Mermaid) appends its own zoom pill to the
      // diagram wrapper; drop any stragglers defensively.
      canvas.querySelectorAll(".pele-zoom").forEach((el) => el.remove());
    };
    const overlayObserver = new MutationObserver(stripInjectedOverlays);
    overlayObserver.observe(this.previewCanvasEl, {
      childList: true,
      subtree: true,
    });
    this.register(() => overlayObserver.disconnect());

    // Re-fit once the pane has a real size (first open renders before layout),
    // and keep the diagram inside the bounds when the pane is resized.
    const resizeObserver = new ResizeObserver(() => {
      if (!this.previewCanvasEl) return;
      if (this.modeSwitching) return;
      if (!this.viewInitialized) {
        this.fitToWindow();
      } else {
        this.applyViewportTransform();
      }
    });
    resizeObserver.observe(this.viewportEl);
    this.register(() => resizeObserver.disconnect());

    const initialDoc = this.data ?? "";
    this.languageId = languageForDocument(initialDoc);

    this.editorView = new EditorView({
      state: EditorState.create({
        doc: initialDoc,
        extensions: [
          lineNumbers(),
          foldGutter({
            markerDOM: (open) => {
              const marker = createSpan({ cls: "mermaid-scribe-fold-marker" });
              marker.toggleClass("is-collapsed", !open);
              setIcon(marker, open ? "chevron-down" : "chevron-right");
              return marker;
            },
          }),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          keymap.of([
            ...defaultKeymap,
            ...historyKeymap,
            ...foldKeymap,
            indentWithTab,
          ]),
          this.wrapCompartment.of(
            this.wrapLines ? EditorView.lineWrapping : [],
          ),
          this.languageCompartment.of(languageSupportFor(this.languageId)),
          syntaxHighlighting(mermaidHighlightStyle),
          mermaidClipboardNormalization(),
          nonTextHighlight(),
          stateDiagramHighlighting(),
          mmdColorSwatches(this.plugin.app),
          foldByIndent(),
          frontmatterHighlighting(),
          createFrontmatterInputSupport(
            () => true,
            false,
            () => true,
            this.plugin.app,
          ),
          createFrontmatterIndentNormalizer(() => true, false),
          createFrontmatterTypingMenu(
            () => true,
            false,
            () => true,
            this.plugin.app,
          ),
          floatingMenuTypingFilter(),
          snippetViewTracker(),
          createCodeCompletionKeys(this.plugin.app, () => true, false),
          autocompletion({
            override: [
              createMermaidCompletionSource(
                () => this.getSymbols(),
                this.plugin.app,
              ),
            ],
            icons: false,
            addToOptions: [
              {
                position: 10,
                render: (completion, state) =>
                  buildCompletionItem(completion, state),
              },
            ],
          }),
          createColorKeymap(this.plugin, () => true, false),
          this.symbolHoverTooltip(),
          mermaidDocumentLinter(() => this.plugin.settings.diagramThemeSource),
          EditorView.updateListener.of((update) => this.onEditorUpdate(update)),
          EditorView.theme({
            "&": {
              height: "100%",
              fontSize: "14px",
              backgroundColor: "var(--background-primary)",
              color: "var(--text-normal)",
            },
            ".cm-content": { caretColor: "var(--text-normal)" },
            ".cm-scroller": {
              fontFamily: "var(--font-monospace)",
              overflow: "auto",
            },
            ".cm-gutters": {
              backgroundColor: "var(--background-secondary)",
              color: "var(--text-muted)",
              border: "none",
            },
            ".cm-activeLine": {
              backgroundColor: "var(--background-modifier-hover)",
            },
            ".cm-activeLineGutter": {
              backgroundColor: "var(--background-modifier-hover)",
            },
            ".cm-selectionBackground, ::selection": {
              backgroundColor: "var(--text-selection)",
            },
            // Completion popup: editor-theme rules take precedence over
            // CodeMirror's baseTheme, so no `!important` is needed.
            ".cm-tooltip.cm-tooltip-autocomplete > ul > li": {
              padding: "6px 12px",
              marginBottom: "1px",
              borderRadius: "var(--radius-s, 4px)",
              whiteSpace: "normal",
            },
            ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
              backgroundColor: "var(--background-modifier-hover)",
              color: "var(--text-normal)",
            },
            ".cm-tooltip-autocomplete .cm-completionLabel, .cm-tooltip-autocomplete .cm-completionDetail":
              {
                display: "none",
              },
            "&.cm-focused": { outline: "none" },
          }),
        ],
      }),
      parent: editorEl,
    });

    this.registerEvent(
      this.app.workspace.on("css-change", () => this.schedulePreview()),
    );

    this.updateSelectFromDoc();
    this.schedulePreview();
  }

  async onClose(): Promise<void> {
    this.previewCopyControl?.destroy();
    this.previewCopyControl = null;
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    this.editorView?.destroy();
    this.editorView = null;
    if (this.modeSwitchTimer !== null) {
      window.clearTimeout(this.modeSwitchTimer);
      this.modeSwitchTimer = null;
    }
    this.modeSwitching = false;
    this.previewEl = null;
    this.viewportEl = null;
    this.previewCanvasEl = null;
    this.zoomLabelEl = null;
    this.selectEl = null;
    this.splitEl = null;
    this.splitDividerEl = null;
    this.resizePointerId = null;
    this.segEl = null;
    this.modeButtons = [];
    this.wrapButtonEl = null;
  }

  getViewData(): string {
    return this.editorView?.state.doc.toString() ?? this.data ?? "";
  }

  setViewData(data: string, _clear: boolean): void {
    this.data = data;

    if (!this.editorView) return;

    const current = this.editorView.state.doc.toString();
    if (current !== data) {
      this.syncing = true;
      this.editorView.dispatch({
        changes: { from: 0, to: current.length, insert: data },
      });
      this.syncing = false;
    }

    this.updateLanguage();
    this.updateSelectFromDoc();
    this.viewInitialized = false;
    this.schedulePreview();
  }

  clear(): void {
    this.data = "";
    if (this.editorView) {
      const length = this.editorView.state.doc.length;
      this.syncing = true;
      this.editorView.dispatch({
        changes: { from: 0, to: length, insert: "" },
      });
      this.syncing = false;
    }
    this.previewCanvasEl?.empty();
    this.viewInitialized = false;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.diagramWidth = 0;
    this.diagramHeight = 0;
    this.diagramSvgEl = null;
    this.applyViewportTransform();
  }

  private onEditorUpdate(update: ViewUpdate): void {
    if (!update.docChanged || this.syncing) return;
    this.requestSave();
    this.updateLanguage();
    this.updateSelectFromDoc();
    this.schedulePreview();
  }

  private getSymbols(): MermaidSymbol[] {
    const doc = this.getViewData();
    if (this.symbolsDoc !== doc) {
      this.symbolsDoc = doc;
      this.symbolsCache = extractSymbols(doc);
    }
    return this.symbolsCache;
  }

  private symbolHoverTooltip(): Extension {
    return hoverTooltip((view, pos) => {
      const line = view.state.doc.lineAt(pos);
      const word = wordAt(line.from, line.text, pos);
      if (!word) return null;

      const symbol = this.getSymbols().find((item) => item.name === word.word);
      if (!symbol) return null;

      return {
        pos: word.from,
        end: word.to,
        above: true,
        create: () => {
          const dom = createDiv({ cls: "mermaid-scribe-hover" });
          dom.createDiv({ cls: "mermaid-scribe-hover-title", text: symbol.name });
          dom.createDiv({
            text: t("hover.definition", {
              kind: symbol.kind,
              line: symbol.line,
            }),
          });
          if (symbol.label) {
            dom.createDiv({ cls: "mermaid-scribe-hover-label", text: symbol.label });
          }
          return { dom };
        },
      };
    });
  }

  /** Re-renders the preview (e.g. after changing the theme source setting). */
  refreshPreview(): void {
    this.schedulePreview();
  }

  private schedulePreview(): void {
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
    }
    const delay = Math.max(0, this.plugin.settings.previewDebounceMs);
    this.previewTimer = window.setTimeout(() => {
      this.previewTimer = null;
      void this.renderPreview();
    }, delay);
  }

  private async renderPreview(): Promise<void> {
    const previewEl = this.previewEl;
    if (!previewEl) return;

    const code = this.getViewData().trim();
    const token = ++this.renderToken;

    if (!code) {
      this.previewCanvasEl?.empty();
      this.viewInitialized = false;
      return;
    }

    // Render into an offscreen but attached container so Mermaid can measure
    // text, then swap it in. This also avoids stale async renders overwriting
    // a newer preview.
    const staging = createDiv({ cls: "mermaid-scribe-preview-staging" });
    previewEl.appendChild(staging);

    try {
      await renderMermaidInto(
        this.plugin,
        staging,
        code,
        this.file?.path ?? "",
        this,
      );
    } catch (error) {
      staging.remove();
      if (token === this.renderToken) {
        const canvas = this.previewCanvasEl;
        if (canvas) {
          canvas.empty();
          canvas.createDiv({
            cls: "mermaid-scribe-error",
            text: `Mermaid render error: ${String(error)}`,
          });
        }
        this.viewInitialized = false;
        this.zoom = 1;
        this.panX = 0;
        this.panY = 0;
        this.applyViewportTransform();
      }
      return;
    }

    if (token !== this.renderToken) {
      staging.remove();
      return;
    }

    // Measure inside the 800px-wide staging environment, then swap in.
    const measured = this.pinDiagramSize(staging);
    staging.classList.remove("mermaid-scribe-preview-staging");
    const canvas = this.previewCanvasEl;
    if (!canvas) {
      staging.remove();
      return;
    }
    canvas.empty();
    canvas.appendChild(staging);
    if (measured && !this.viewInitialized) {
      this.fitToWindow();
    } else {
      this.applyViewportTransform();
    }
  }

  private updateSelectFromDoc(): void {
    if (!this.selectEl) return;

    const firstLine = diagramHeaderLine(this.getViewData());
    const template = firstLine ? findTemplateByHeader(firstLine) : undefined;
    this.selectEl.value = template ? template.header : "";
  }

  private updateLanguage(): void {
    if (!this.editorView) return;

    const nextId = languageForDocument(this.getViewData());
    if (nextId === this.languageId) return;

    this.languageId = nextId;
    this.editorView.dispatch({
      effects: this.languageCompartment.reconfigure(languageSupportFor(nextId)),
    });
  }

  private onTypeChange(): void {
    const header = this.selectEl?.value;
    if (!header) return;

    const template = DIAGRAM_TEMPLATES.find((item) => item.header === header);
    if (!template) return;

    const applyTemplate = () => {
      const lines = this.getViewData().split("\n");
      const block = findFrontmatterBlock(
        (index) => lines[index] ?? "",
        lines.length - 1,
      );
      const prefix =
        block && block.end !== null
          ? `${lines.slice(0, block.end + 1).join("\n")}\n`
          : "";
      this.replaceWholeDocument(`${prefix}${template.header}\n${template.body}`);
    };

    if (!this.getViewData().trim()) {
      applyTemplate();
      return;
    }

    new ConfirmReplaceModal(
      this.app,
      templateLabel(template),
      applyTemplate,
      () => this.updateSelectFromDoc(),
    ).open();
  }

  private replaceWholeDocument(text: string): void {
    const view = this.editorView;
    if (!view) {
      this.data = text;
      this.schedulePreview();
      return;
    }

    const length = view.state.doc.length;
    this.syncing = true;
    view.dispatch({
      changes: { from: 0, to: length, insert: text },
    });
    this.syncing = false;

    this.requestSave();
    this.updateLanguage();
    this.updateSelectFromDoc();
    // A different diagram type: start from the fitted view again.
    this.viewInitialized = false;
    this.schedulePreview();
  }

  /** Segmented 代码 / 分屏 / 预览 switch in the toolbar. */
  private createViewModeSwitch(toolbar: HTMLElement): void {
    const seg = toolbar.createDiv({
      cls: "mermaid-scribe-seg",
      attr: {
        role: "group",
        "aria-label": t("toolbar.viewMode"),
        "data-mode": this.viewMode,
      },
    });
    this.segEl = seg;
    seg.createDiv({ cls: "mermaid-scribe-seg-thumb" });
    const defs: Array<{ mode: ViewMode; icon: string; label: string }> = [
      { mode: "code", icon: "code", label: t("toolbar.modeCode") },
      { mode: "split", icon: "columns-2", label: t("toolbar.modeSplit") },
      { mode: "preview", icon: "eye", label: t("toolbar.modePreview") },
    ];
    this.modeButtons = defs.map((def) => {
      const button = seg.createEl("button", {
        cls: "mermaid-scribe-seg-btn",
        attr: {
          type: "button",
          "aria-pressed": String(def.mode === this.viewMode),
        },
      });
      setIcon(button, def.icon);
      button.createSpan({ text: def.label });
      button.addEventListener("click", () => this.setViewMode(def.mode));
      return { mode: def.mode, el: button };
    });
    this.updateModeButtons();
  }

  private updateModeButtons(): void {
    for (const { mode, el } of this.modeButtons) {
      const active = mode === this.viewMode;
      el.toggleClass("is-active", active);
      el.setAttribute("aria-pressed", String(active));
    }
  }

  private setViewMode(mode: ViewMode): void {
    if (this.viewMode === mode) return;
    this.viewMode = mode;
    if (this.splitEl) this.splitEl.dataset.mode = mode;
    if (this.segEl) this.segEl.dataset.mode = mode;
    this.updateModeButtons();

    // The panes animate their flex-basis; ignore intermediate sizes and
    // re-fit/re-clamp once the layout settles.
    this.modeSwitching = true;
    if (this.modeSwitchTimer !== null) {
      window.clearTimeout(this.modeSwitchTimer);
    }
    this.modeSwitchTimer = window.setTimeout(() => {
      this.modeSwitchTimer = null;
      this.modeSwitching = false;
      if (!this.viewportEl) return;
      if (!this.viewInitialized) {
        this.fitToWindow();
      } else {
        this.applyViewportTransform();
      }
      this.editorView?.requestMeasure();
    }, 480);
  }

  private clampSplitRatio(ratio: number): number {
    if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO;
    return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio));
  }

  private applySplitRatio(ratio: number): void {
    this.splitRatio = this.clampSplitRatio(ratio);
    const percent = this.splitRatio * 100;
    this.splitEl?.style.setProperty(
      "--mermaid-scribe-split-ratio",
      `${percent}%`,
    );
    this.splitDividerEl?.setAttribute(
      "aria-valuenow",
      String(Math.round(percent)),
    );
  }

  private persistSplitRatio(): void {
    if (this.plugin.settings.mmdSplitRatio === this.splitRatio) return;
    this.plugin.settings.mmdSplitRatio = this.splitRatio;
    void this.plugin.saveSettings();
  }

  /** Pointer drag and double-click reset for the code / preview boundary. */
  private registerSplitResize(divider: HTMLElement): void {
    divider.addEventListener("pointerdown", (event) => {
      const split = this.splitEl;
      if (event.button !== 0 || this.viewMode !== "split" || !split) return;
      event.preventDefault();
      this.resizePointerId = event.pointerId;
      this.resizeStartX = event.clientX;
      this.resizeStartRatio = this.splitRatio;
      split.addClass("is-resizing");
      divider.addClass("is-dragging");
      divider.setPointerCapture(event.pointerId);
    });

    divider.addEventListener("pointermove", (event) => {
      const split = this.splitEl;
      if (this.resizePointerId !== event.pointerId || !split) return;
      const width = split.getBoundingClientRect().width;
      if (!width) return;
      this.applySplitRatio(
        this.resizeStartRatio + (event.clientX - this.resizeStartX) / width,
      );
    });

    const finishResize = (event: PointerEvent) => {
      if (this.resizePointerId !== event.pointerId) return;
      this.resizePointerId = null;
      this.splitEl?.removeClass("is-resizing");
      divider.removeClass("is-dragging");
      if (divider.hasPointerCapture(event.pointerId)) {
        divider.releasePointerCapture(event.pointerId);
      }
      this.persistSplitRatio();
    };
    divider.addEventListener("pointerup", finishResize);
    divider.addEventListener("pointercancel", finishResize);
    divider.addEventListener("lostpointercapture", finishResize);

    divider.addEventListener("dblclick", (event) => {
      if (event.button !== 0 || this.viewMode !== "split") return;
      event.preventDefault();
      this.applySplitRatio(DEFAULT_SPLIT_RATIO);
      this.persistSplitRatio();
    });
  }

  private toggleWrap(): void {
    this.wrapLines = !this.wrapLines;
    this.editorView?.dispatch({
      effects: this.wrapCompartment.reconfigure(
        this.wrapLines ? EditorView.lineWrapping : [],
      ),
    });
    this.updateWrapButton();
  }

  private updateWrapButton(): void {
    const button = this.wrapButtonEl;
    if (!button) return;
    const label = this.wrapLines
      ? t("editor.noWrapLines")
      : t("editor.wrapLines");
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
    button.setAttribute("aria-pressed", String(this.wrapLines));
    button.toggleClass("is-active", this.wrapLines);
  }

  /** Drag-to-pan on the preview viewport. */
  private registerPanning(viewport: HTMLElement): void {
    viewport.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const startX = event.clientX;
      const startY = event.clientY;
      const startPanX = this.panX;
      const startPanY = this.panY;
      viewport.addClass("is-panning");

      const onMove = (moveEvent: MouseEvent) => {
        this.panX = startPanX + (moveEvent.clientX - startX);
        this.panY = startPanY + (moveEvent.clientY - startY);
        this.applyViewportTransform();
      };
      const onUp = () => {
        viewport.removeClass("is-panning");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }

  /** Mouse wheel zoom anchored at the pointer position. */
  private registerWheelZoom(viewport: HTMLElement): void {
    viewport.addEventListener(
      "wheel",
      (event) => {
        if (!this.diagramWidth || !this.diagramHeight) return;
        event.preventDefault();

        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
        const delta = event.deltaY * unit;
        if (delta === 0) return;

        // One wheel notch (~100px) ≈ 1.16x; clamped for fast/trackpad wheels.
        const factor = Math.min(1.5, Math.max(0.67, Math.pow(1.0015, -delta)));
        const rect = viewport.getBoundingClientRect();
        this.zoomAtPoint(
          factor,
          event.clientX - rect.left,
          event.clientY - rect.top,
        );
      },
      { passive: false },
    );
  }

  /** Zooms keeping the given viewport point fixed under the cursor. */
  private zoomAtPoint(factor: number, pointX: number, pointY: number): void {
    const viewport = this.viewportEl;
    if (!viewport || !this.diagramWidth || !this.diagramHeight) return;
    const next = Math.min(8, Math.max(0.1, this.zoom * factor));
    if (next === this.zoom) return;
    this.panX = pointX - (pointX - this.panX) * (next / this.zoom);
    this.panY = pointY - (pointY - this.panY) * (next / this.zoom);
    this.zoom = next;
    this.applyViewportTransform();
  }

  /**
   * Measures the rendered diagram inside the (offscreen, 800px-wide) staging
   * container and pins the SVG to that pixel size. Mermaid's own attributes
   * (`width="100%"` plus an inline `max-width`) are unreliable for scaling,
   * so the measured layout size becomes the zoom baseline.
   */
  private pinDiagramSize(container: HTMLElement): boolean {
    const svg = container.querySelector("svg");
    if (!svg) {
      this.diagramWidth = 0;
      this.diagramHeight = 0;
      this.diagramSvgEl = null;
      return false;
    }
    this.diagramSvgEl = svg;
    const rect = svg.getBoundingClientRect();
    let width = rect.width;
    let height = rect.height;
    if (!width || !height) {
      const viewBox = (svg.getAttribute("viewBox") ?? "")
        .split(/[\s,]+/)
        .map(Number);
      if (viewBox.length === 4 && viewBox.every(Number.isFinite)) {
        width = viewBox[2];
        height = viewBox[3];
      }
    }
    if (!width || !height) {
      this.diagramWidth = 0;
      this.diagramHeight = 0;
      return false;
    }
    // Drop Mermaid's inline size caps only — the rest of the inline style
    // (theme variables) must stay.
    svg.style.removeProperty("max-width");
    svg.style.removeProperty("max-height");
    svg.style.width = `${width}px`;
    svg.style.height = `${height}px`;
    this.diagramWidth = width;
    this.diagramHeight = height;
    return true;
  }

  /**
   * Image-viewer style bounds: when the diagram is larger than the viewport
   * it may not be dragged past its edges; when smaller it stays centred.
   * This keeps repeated zoom clicks from drifting the diagram out of view.
   */
  private clampPan(): void {
    const viewport = this.viewportEl;
    if (!viewport || !this.diagramWidth || !this.diagramHeight) return;
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    if (!vw || !vh) return;
    const scaledW = this.diagramWidth * this.zoom;
    const scaledH = this.diagramHeight * this.zoom;
    if (scaledW <= vw) {
      this.panX = (vw - scaledW) / 2;
    } else {
      this.panX = Math.min(0, Math.max(vw - scaledW, this.panX));
    }
    if (scaledH <= vh) {
      this.panY = (vh - scaledH) / 2;
    } else {
      this.panY = Math.min(0, Math.max(vh - scaledH, this.panY));
    }
  }

  private applyViewportTransform(): void {
    const canvas = this.previewCanvasEl;
    if (!canvas) return;
    this.clampPan();
    // CSS `zoom` is a layout-level scale, so text and vector content stay
    // crisp at any zoom level (unlike a rasterised transform layer).
    // Note: the element's own `transform` is expressed in the zoomed
    // coordinate space, so a translate would be multiplied by the zoom —
    // divide by it to keep pan values in viewport pixels.
    canvas.style.zoom = String(this.zoom);
    canvas.style.transform = `translate(${this.panX / this.zoom}px, ${this.panY / this.zoom}px)`;
    if (this.zoomLabelEl) {
      this.zoomLabelEl.setText(`${Math.round(this.zoom * 100)}%`);
    }
  }

  /** Zoom keeping the viewport centre stable. */
  private zoomBy(factor: number): void {
    const viewport = this.viewportEl;
    if (!viewport || !this.diagramWidth || !this.diagramHeight) return;
    const next = Math.min(8, Math.max(0.1, this.zoom * factor));
    const cx = viewport.clientWidth / 2;
    const cy = viewport.clientHeight / 2;
    this.panX = cx - (cx - this.panX) * (next / this.zoom);
    this.panY = cy - (cy - this.panY) * (next / this.zoom);
    this.zoom = next;
    this.applyViewportTransform();
  }

  /** Scales the diagram down to fit the window and centres it. */
  private fitToWindow(): void {
    const viewport = this.viewportEl;
    const width = this.diagramWidth;
    const height = this.diagramHeight;
    // Wait for real layout: fitting against a 0-sized pane would set bogus
    // pan/zoom that later zoom clicks would inherit as their centre.
    if (
      !viewport ||
      !width ||
      !height ||
      !viewport.clientWidth ||
      !viewport.clientHeight
    ) {
      return;
    }
    const pad = 24;
    const availW = Math.max(1, viewport.clientWidth - pad * 2);
    const availH = Math.max(1, viewport.clientHeight - pad * 2);
    const scale = Math.max(0.1, Math.min(1, availW / width, availH / height));
    this.zoom = scale;
    this.panX = (viewport.clientWidth - width * scale) / 2;
    this.panY = (viewport.clientHeight - height * scale) / 2;
    this.viewInitialized = true;
    this.applyViewportTransform();
  }

  /** Opens the export dialog with a live preview of the diagram. */
  private openExportModal(): void {
    const svg = this.renderSvgForExport();
    if (!svg) {
      new Notice(t("export.empty"));
      return;
    }
    new ExportModal(
      this.app,
      svg,
      this.file?.basename ?? "diagram",
      (options) => {
        void exportDiagram({
          app: this.app,
          svg,
          options,
          defaultPath: (kind) =>
            defaultPathBesideFile(
              this.app,
              this.file?.path,
              this.file?.basename ?? "diagram",
              kind,
            ),
          folder: this.file?.parent?.path ?? "",
          baseName: this.file?.basename ?? "diagram",
        });
      },
    ).open();
  }

  /**
   * Serializes the diagram exactly as previewed. Scoped to the tracked
   * diagram SVG — a `previewEl.querySelector("svg")` lookup would pick up
   * the download button's icon, which sits earlier in the DOM.
   */
  private renderSvgForExport(): string | null {
    const svg = this.diagramSvgEl;
    if (!svg) return null;

    const clone = svg.cloneNode(true) as SVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
    // Strip the view's size caps only; export at the base size.
    clone.style.removeProperty("max-width");
    clone.style.removeProperty("max-height");
    clone.style.width = `${this.diagramWidth || svg.clientWidth || 800}px`;
    clone.style.height = this.diagramHeight
      ? `${this.diagramHeight}px`
      : "auto";
    return new XMLSerializer().serializeToString(clone);
  }
}
