import { Notice, TextFileView, WorkspaceLeaf, normalizePath } from "obsidian";
import { Compartment, EditorState, Extension } from "@codemirror/state";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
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
import { frontmatterHighlighting } from "../editor/frontmatter-highlight";
import {
  createFrontmatterInputSupport,
  createFrontmatterTypingMenu,
} from "../editor/frontmatter-tab";
import { createCodeCompletionKeys } from "../editor/code-completion-keys";
import {
  findFrontmatterBlock,
  firstHeaderLineAfterFrontmatter,
} from "../analysis/frontmatter";
import { mermaidDocumentLinter } from "../editor/mermaid-diagnostics";
import { renderMermaidInto } from "../rendering/diagram-render";
import { extractSymbols, MermaidSymbol } from "../analysis/symbols";
import { ConfirmReplaceModal } from "../modals/confirm-replace-modal";
import { ColorPickerModal } from "../modals/color-picker-modal";
import { detectColorFormat, formatColor } from "../colors";
import { t, templateLabel } from "../i18n";
import type MermaidScribePlugin from "../main";

export const VIEW_TYPE_MMD = "mermaid-scribe-mmd-view";

type MermaidLanguageId =
  | "mermaid"
  | "flowchart"
  | "sequence"
  | "mindmap"
  | "pie"
  | "journey"
  | "requirement"
  | "gantt";

interface MermaidExportApi {
  render?: (id: string, text: string) => unknown;
}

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

async function svgToPng(svg: string, scale: number): Promise<ArrayBuffer> {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  const svgEl = parsed.documentElement as unknown as SVGSVGElement;

  let width = parseFloat(svgEl.getAttribute("width") ?? "");
  let height = parseFloat(svgEl.getAttribute("height") ?? "");
  const viewBox = (svgEl.getAttribute("viewBox") ?? "")
    .split(/[\s,]+/)
    .map(Number);

  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    if (viewBox.length === 4 && viewBox.every(Number.isFinite)) {
      width = viewBox[2];
      height = viewBox[3];
    }
  }
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    width = 800;
    height = 600;
  }

  svgEl.setAttribute("width", String(width));
  svgEl.setAttribute("height", String(height));

  const serialized = new XMLSerializer().serializeToString(svgEl);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;

  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(t("export.decodeFailed")));
    image.src = url;
  });

  const canvas = createEl("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));

  const context = canvas.getContext("2d");
  if (!context) throw new Error(t("export.canvasUnavailable"));

  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) throw new Error(t("export.pngEncodeFailed"));

  return blob.arrayBuffer();
}

export class MmdView extends TextFileView {
  private editorView: EditorView | null = null;
  private previewEl: HTMLElement | null = null;
  private selectEl: HTMLSelectElement | null = null;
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

    const colorButton = toolbar.createEl("button", {
      text: t("toolbar.color"),
    });
    colorButton.addEventListener("click", () => this.pickColor());

    const exportSvgButton = toolbar.createEl("button", {
      text: t("toolbar.exportSvg"),
    });
    exportSvgButton.addEventListener("click", () => void this.exportDiagram("svg"));

    const exportPngButton = toolbar.createEl("button", {
      text: t("toolbar.exportPng"),
    });
    exportPngButton.addEventListener("click", () => void this.exportDiagram("png"));

    const split = this.contentEl.createDiv({ cls: "mermaid-scribe-split" });
    const editorEl = split.createDiv({ cls: "mermaid-scribe-editor" });
    this.previewEl = split.createDiv({ cls: "mermaid-scribe-preview" });

    const initialDoc = this.data ?? "";
    this.languageId = languageForDocument(initialDoc);

    this.editorView = new EditorView({
      state: EditorState.create({
        doc: initialDoc,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.lineWrapping,
          this.languageCompartment.of(languageSupportFor(this.languageId)),
          syntaxHighlighting(mermaidHighlightStyle),
          foldByIndent(),
          frontmatterHighlighting(),
          createFrontmatterInputSupport(() => true, false),
          createFrontmatterTypingMenu(() => true, false),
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
          createColorKeymap(this.plugin, () => true),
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
    if (this.previewTimer !== null) {
      window.clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
    this.editorView?.destroy();
    this.editorView = null;
    this.previewEl = null;
    this.selectEl = null;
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
    this.previewEl?.empty();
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
      previewEl.empty();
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
        previewEl.empty();
        previewEl.createDiv({
          cls: "mermaid-scribe-error",
          text: `Mermaid render error: ${String(error)}`,
        });
      }
      return;
    }

    if (token !== this.renderToken) {
      staging.remove();
      return;
    }

    staging.classList.remove("mermaid-scribe-preview-staging");
    previewEl.empty();
    previewEl.appendChild(staging);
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
    this.schedulePreview();
  }

  private pickColor(): void {
    const view = this.editorView;
    if (!view) return;

    const selection = view.state.selection.main;
    const selected = view.state.sliceDoc(selection.from, selection.to);
    const line = view.state.doc.lineAt(selection.from);
    const format = detectColorFormat(
      line.text.slice(0, selection.from - line.from),
    );

    new ColorPickerModal(this.app, selected, (hex, alpha) => {
      const effective = alpha !== undefined && alpha < 1 ? "rgba" : format;
      view.dispatch(
        view.state.replaceSelection(formatColor(hex, effective, alpha ?? 1)),
        { scrollIntoView: true },
      );
      view.focus();
    }).open();
  }

  private async exportDiagram(kind: "svg" | "png"): Promise<void> {
    const code = this.getViewData().trim();
    if (!code) {
      new Notice(t("export.empty"));
      return;
    }

    try {
      const svg = await this.renderSvgForExport(code);
      if (!svg) throw new Error(t("export.failed", { message: "render unavailable" }));

      const path = await this.uniqueExportPath(kind);
      if (kind === "svg") {
        await this.app.vault.create(path, svg);
      } else {
        const png = await svgToPng(svg, 2);
        await this.app.vault.createBinary(path, png);
      }
      new Notice(t("export.done", { path }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(t("export.failed", { message }));
    }
  }

  private async renderSvgForExport(code: string): Promise<string | null> {
    const mermaid = (window as unknown as { mermaid?: MermaidExportApi }).mermaid;
    if (typeof mermaid?.render === "function") {
      try {
        const id = `mermaid-scribe-export-${Date.now()}`;
        const result = (await Promise.resolve(mermaid.render(id, code))) as
          | string
          | { svg?: string }
          | undefined;
        if (typeof result === "string" && result.includes("<svg")) return result;
        if (result && typeof result === "object" && typeof result.svg === "string") {
          return result.svg;
        }
      } catch {
        // Fall back to the rendered preview below.
      }
    }

    const rendered = this.previewEl?.querySelector("svg");
    if (!rendered) return null;

    const clone = rendered.cloneNode(true) as SVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    return new XMLSerializer().serializeToString(clone);
  }

  private async uniqueExportPath(kind: "svg" | "png"): Promise<string> {
    const file = this.file;
    const folder = file?.parent?.path ?? "";
    const base = file?.basename ?? "diagram";
    const build = (suffix: string) =>
      normalizePath(
        folder && folder !== "/"
          ? `${folder}/${base}${suffix}.${kind}`
          : `${base}${suffix}.${kind}`,
      );

    let candidate = build("");
    let index = 1;
    while (this.app.vault.getAbstractFileByPath(candidate)) {
      candidate = build(` ${index}`);
      index++;
    }
    return candidate;
  }
}
