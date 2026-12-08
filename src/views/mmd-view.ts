import { MarkdownRenderer, Notice, TextFileView, WorkspaceLeaf } from "obsidian";
import { Compartment, EditorState, Extension } from "@codemirror/state";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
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
import { autocompletion } from "@codemirror/autocomplete";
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
import { mermaidCompletionSource } from "../editor/mermaid-completion";
import { mermaidDocumentLinter } from "../editor/mermaid-diagnostics";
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

function firstMeaningfulLine(text: string): string {
  return text.split("\n").find((line) => line.trim().length > 0) ?? "";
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

export class MmdView extends TextFileView {
  private editorView: EditorView | null = null;
  private previewEl: HTMLElement | null = null;
  private selectEl: HTMLSelectElement | null = null;
  private readonly languageCompartment = new Compartment();
  private languageId: MermaidLanguageId = "mermaid";
  private syncing = false;
  private previewTimer: number | null = null;
  private renderToken = 0;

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
        text: template.label,
        attr: { value: template.header },
      });
    }
    this.selectEl.addEventListener("change", () => this.onTypeChange());

    const split = this.contentEl.createDiv({ cls: "mermaid-scribe-split" });
    const editorEl = split.createDiv({ cls: "mermaid-scribe-editor" });
    this.previewEl = split.createDiv({ cls: "mermaid-scribe-preview" });

    const initialDoc = this.data ?? "";
    this.languageId = detectLanguageId(firstMeaningfulLine(initialDoc));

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
          autocompletion({ override: [mermaidCompletionSource] }),
          mermaidDocumentLinter(),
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
    const staging = document.createElement("div");
    staging.style.position = "absolute";
    staging.style.left = "-10000px";
    staging.style.top = "0";
    staging.style.width = "800px";
    previewEl.appendChild(staging);

    const markdown = ["```mermaid", code, "```"].join("\n");

    try {
      await MarkdownRenderer.render(
        this.app,
        markdown,
        staging,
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

    staging.removeAttribute("style");
    previewEl.empty();
    previewEl.appendChild(staging);
  }

  private updateSelectFromDoc(): void {
    if (!this.selectEl) return;

    const firstLine = firstMeaningfulLine(this.getViewData());
    const template = firstLine ? findTemplateByHeader(firstLine) : undefined;
    this.selectEl.value = template ? template.header : "";
  }

  private updateLanguage(): void {
    if (!this.editorView) return;

    const nextId = detectLanguageId(firstMeaningfulLine(this.getViewData()));
    if (nextId === this.languageId) return;

    this.languageId = nextId;
    this.editorView.dispatch({
      effects: this.languageCompartment.reconfigure(languageSupportFor(nextId)),
    });
  }

  private onTypeChange(): void {
    const header = this.selectEl?.value;
    if (!header) return;

    const view = this.editorView;
    if (!view) {
      this.data = header;
      this.schedulePreview();
      return;
    }

    const doc = view.state.doc;
    let firstLineNo = 0;
    for (let lineNo = 1; lineNo <= doc.lines; lineNo++) {
      if (doc.line(lineNo).text.trim().length > 0) {
        firstLineNo = lineNo;
        break;
      }
    }

    if (firstLineNo === 0) {
      view.dispatch({
        changes: { from: 0, to: doc.length, insert: header },
        selection: { anchor: header.length },
      });
      return;
    }

    const line = doc.line(firstLineNo);
    if (findTemplateByHeader(line.text)) {
      // Replace only the header text so the cursor and undo history survive.
      const indent = line.text.match(/^\s*/)?.[0] ?? "";
      const from = line.from + indent.length;
      view.dispatch({
        changes: { from, to: line.to, insert: header },
      });
    } else {
      new Notice(
        "Current first line is not a recognized diagram header; header inserted above it.",
      );
      view.dispatch({
        changes: { from: line.from, to: line.from, insert: `${header}\n` },
      });
    }
    // The update listener refreshes language mode, toolbar state and preview.
  }
}
