import type { EventRef } from "obsidian";
import { Notice, setIcon } from "obsidian";
import { EditorState, Extension, Range, StateField } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";
import type MermaidScribePlugin from "../main";
import { t } from "../i18n";
import { ExportModal } from "../modals/export-modal";
import { renderMermaidInto } from "../rendering/diagram-render";
import {
  createCopyControl,
  type CopyControlHandle,
} from "../rendering/copy-control";
import {
  defaultPathBesideFile,
  exportDiagram,
} from "../utils/diagram-export";
import { getCachedMermaidFences, stripQuotePrefix } from "./mermaid-fence";

export type MarkdownBlockMode = "code" | "preview";

const controllers = new WeakMap<HTMLElement, MarkdownBlockController>();
const activeControllers = new Set<MarkdownBlockController>();

class MarkdownBlockController {
  private readonly toggleEl: HTMLElement;
  private readonly segEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly viewportEl: HTMLElement;
  private readonly previewEl: HTMLElement;
  private zoomLabelEl: HTMLElement | null = null;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private viewInitialized = false;
  private diagramWidth = 0;
  private diagramHeight = 0;
  private diagramSvgEl: SVGSVGElement | null = null;
  private readonly buttons: Array<{ mode: MarkdownBlockMode; el: HTMLButtonElement }>;
  private code: string;
  private fenceFrom: number;
  private fenceTo: number;
  private renderedCode: string | null = null;
  private renderTimer: number | null = null;
  private renderToken = 0;
  private positionFrame: number | null = null;
  private destroyed = false;
  private cssRef: EventRef | null;
  private activeLeafRef: EventRef | null;
  private layoutRef: EventRef | null;
  private copyControl: CopyControlHandle | null = null;
  private readonly onScroll: () => void;
  private readonly onWindowResize: () => void;
  private readonly onFocusChange: () => void;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    _root: HTMLElement,
    readonly plugin: MermaidScribePlugin,
    private view: EditorView,
    readonly quoteDepth: number,
    fenceFrom: number,
    fenceTo: number,
    code: string,
  ) {
    this.code = code;
    this.fenceFrom = fenceFrom;
    this.fenceTo = fenceTo;

    this.toggleEl = activeDocument.body.createDiv({
      cls: "mermaid-scribe-md-block-toggle is-hidden",
    });
    this.segEl = this.toggleEl.createDiv({
      cls: "mermaid-scribe-block-seg",
      attr: {
        role: "group",
        "aria-label": t("blockEditor.mode"),
      },
    });
    this.segEl.dataset.mode = this.getMode();
    this.segEl.createDiv({ cls: "mermaid-scribe-block-seg-thumb" });

    const defs: Array<{
      mode: MarkdownBlockMode;
      icon: string;
      label: string;
    }> = [
      { mode: "code", icon: "code", label: t("blockEditor.codeOnly") },
      { mode: "preview", icon: "eye", label: t("blockEditor.livePreview") },
    ];
    this.buttons = defs.map((def) => {
      const button = this.segEl.createEl("button", {
        cls: "mermaid-scribe-block-seg-btn",
        attr: { type: "button", "aria-pressed": "false" },
      });
      setIcon(button, def.icon);
      button.createSpan({ text: def.label });
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.setMode(def.mode);
      });
      return { mode: def.mode, el: button };
    });
    this.toggleEl.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    this.panelEl = activeDocument.body.createDiv({
      cls: "mermaid-scribe-md-block-panel is-hidden",
    });

    const downloadWrap = this.panelEl.createDiv({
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
    downloadButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.openExportModal();
    });
    this.copyControl = createCopyControl({
      parent: downloadWrap,
      variant: "preview",
      preserveTriggerFocus: true,
      getSvg: () => this.serializeDiagramSvg(),
    });

    const controls = this.panelEl.createDiv({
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
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      });
    };
    controlButton("zoom-in", t("preview.zoomIn"), () => this.zoomBy(1.25));
    controlButton("zoom-out", t("preview.zoomOut"), () => this.zoomBy(1 / 1.25));
    controlButton("rotate-ccw", t("preview.reset"), () => this.fitToWindow());

    this.viewportEl = this.panelEl.createDiv({
      cls: "mermaid-scribe-md-block-viewport",
    });
    this.previewEl = this.viewportEl.createDiv({
      cls: "mermaid-scribe-md-block-preview",
    });
    this.registerPanning(this.viewportEl);
    this.registerWheelZoom(this.viewportEl);

    this.panelEl.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    this.cssRef = plugin.app.workspace.on("css-change", () => {
      if (!this.destroyed && this.getMode() === "preview") {
        this.scheduleRender(0);
      }
    });
    // Hiding must also react to focus/layout transitions: Obsidian's Live
    // Preview re-renders a code block when the editor loses focus (or the
    // note switches mode), while the CodeMirror selection may not change.
    this.onFocusChange = () => this.schedulePosition();
    this.activeLeafRef = plugin.app.workspace.on(
      "active-leaf-change",
      this.onFocusChange,
    );
    this.layoutRef = plugin.app.workspace.on(
      "layout-change",
      this.onFocusChange,
    );

    this.onScroll = () => this.schedulePosition();
    this.onWindowResize = () => this.schedulePosition();
    view.scrollDOM.addEventListener("scroll", this.onScroll, {
      passive: true,
    });
    view.dom.addEventListener("focusin", this.onFocusChange);
    view.dom.addEventListener("focusout", this.onFocusChange);
    window.addEventListener("resize", this.onWindowResize);
    this.resizeObserver = new ResizeObserver(() => this.schedulePosition());
    this.resizeObserver.observe(view.dom);

    this.applyMode(0);
  }

  private getMode(): MarkdownBlockMode {
    return this.plugin.mdBlockMode;
  }

  private setMode(mode: MarkdownBlockMode): void {
    if (this.plugin.mdBlockMode === mode) return;
    this.plugin.mdBlockMode = mode;
    for (const controller of activeControllers) {
      if (controller.plugin === this.plugin) controller.applyMode(0);
    }
  }

  private applyMode(renderDelay: number): void {
    const mode = this.getMode();
    this.segEl.dataset.mode = mode;
    for (const { mode: buttonMode, el } of this.buttons) {
      const active = buttonMode === mode;
      el.toggleClass("is-active", active);
      el.setAttribute("aria-pressed", String(active));
    }
    this.panelEl.toggleClass("is-code-only", mode === "code");
    this.schedulePosition();
    if (mode === "code") {
      this.cancelTimer();
      return;
    }
    if (this.renderedCode !== this.code.trim()) {
      this.scheduleRender(renderDelay);
    }
  }

  setCode(code: string): void {
    if (this.code === code) return;
    this.code = code;
    if (this.getMode() === "preview") {
      this.scheduleRender(
        Math.max(0, this.plugin.settings.previewDebounceMs),
      );
    }
  }

  updateGeometry(
    view: EditorView,
    fenceFrom: number,
    fenceTo: number,
  ): void {
    this.view = view;
    if (this.fenceFrom === fenceFrom && this.fenceTo === fenceTo) return;
    this.fenceFrom = fenceFrom;
    this.fenceTo = fenceTo;
    this.schedulePosition();
  }

  private cancelTimer(): void {
    if (this.renderTimer !== null) {
      window.clearTimeout(this.renderTimer);
      this.renderTimer = null;
    }
  }

  private scheduleRender(delay: number): void {
    if (this.destroyed) return;
    this.cancelTimer();
    this.renderTimer = window.setTimeout(() => {
      this.renderTimer = null;
      void this.render();
    }, Math.max(0, delay));
  }

  private schedulePosition(): void {
    if (this.destroyed || this.positionFrame !== null) return;
    this.positionFrame = window.requestAnimationFrame(() => {
      this.positionFrame = null;
      if (!this.destroyed) this.positionUi();
    });
  }

  private lineRectAt(pos: number): DOMRect | null {
    try {
      const domAt = this.view.domAtPos(pos);
      let element =
        domAt.node.nodeType === Node.ELEMENT_NODE
          ? (domAt.node as Element)
          : domAt.node.parentElement;
      while (element && !element.classList.contains("cm-line")) {
        element = element.parentElement;
      }
      return element ? element.getBoundingClientRect() : null;
    } catch {
      return null;
    }
  }

  private hideFloating(): void {
    this.toggleEl.toggleClass("is-hidden", true);
    this.panelEl.toggleClass("is-hidden", true);
  }

  private positionUi(): void {
    const view = this.view;
    // Only show the toggle/panel while this editor is actually focused on
    // the fence source. When focus leaves (or Obsidian switches the block to
    // its rendered preview), hide the floating UI so nothing lingers.
    if (!view.dom.isConnected || !view.hasFocus) {
      this.hideFloating();
      return;
    }
    const editorRect = view.dom.getBoundingClientRect();
    const docLength = view.state.doc.length;
    const start = view.coordsAtPos(Math.min(this.fenceFrom, docLength));
    const end = view.coordsAtPos(Math.min(this.fenceTo, docLength));
    if (!start || editorRect.width < 160 || editorRect.height < 100) {
      this.hideFloating();
      return;
    }
    if (
      end &&
      (end.bottom < editorRect.top + 8 || start.top > editorRect.bottom - 8)
    ) {
      this.hideFloating();
      return;
    }
    this.toggleEl.toggleClass("is-hidden", false);
    this.panelEl.toggleClass("is-hidden", false);

    const margin = 10;
    const fenceLine = this.lineRectAt(this.fenceFrom);
    const blockTop = fenceLine ? fenceLine.top : start.top;
    const blockRight = Math.min(
      fenceLine ? fenceLine.right : editorRect.right - margin,
      editorRect.right - margin,
    );

    // Toggle pill anchored at the top-right corner of the code block.
    const toggleWidth = this.toggleEl.offsetWidth || 150;
    const toggleTop = Math.max(editorRect.top + 6, blockTop + 2);
    const toggleLeft = Math.max(
      editorRect.left + margin,
      blockRight - toggleWidth - 2,
    );
    this.toggleEl.style.left = `${toggleLeft}px`;
    this.toggleEl.style.top = `${toggleTop}px`;

    // Floating preview panel on the right side of the editor, below the
    // toggle row when they would overlap.
    const width = Math.max(
      220,
      Math.min(400, Math.round(editorRect.width * 0.34)),
    );
    const panelLeft = Math.max(
      editorRect.left + margin,
      editorRect.right - width - margin,
    );
    let panelTop = Math.max(
      editorRect.top + 8,
      Math.min(start.top, window.innerHeight - 120),
    );
    const toggleRect = this.toggleEl.getBoundingClientRect();
    if (
      panelLeft < toggleRect.right &&
      panelLeft + width > toggleRect.left &&
      panelTop < toggleRect.bottom + 4
    ) {
      panelTop = Math.min(toggleRect.bottom + 6, editorRect.bottom - 100);
    }
    const maxHeight = Math.max(
      140,
      Math.min(520, editorRect.bottom - panelTop - 8),
    );

    this.panelEl.style.left = `${panelLeft}px`;
    this.panelEl.style.top = `${panelTop}px`;
    this.panelEl.style.width = `${width}px`;
    this.panelEl.style.maxHeight = `${maxHeight}px`;
    this.panelEl.style.height = `${Math.max(140, Math.min(480, maxHeight))}px`;

    if (this.diagramSvgEl) {
      if (!this.viewInitialized) {
        this.fitToWindow();
      } else {
        this.applyViewportTransform();
      }
    }
  }

  private resetPreviewView(): void {
    this.diagramSvgEl = null;
    this.diagramWidth = 0;
    this.diagramHeight = 0;
    this.viewInitialized = false;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.applyViewportTransform();
  }

  private async render(): Promise<void> {
    if (this.destroyed) return;
    const code = this.code.trim();
    const token = ++this.renderToken;

    if (!code) {
      this.resetPreviewView();
      this.previewEl.addClass("is-message");
      this.previewEl.empty();
      this.previewEl.createDiv({
        cls: "mermaid-scribe-md-block-empty",
        text: t("blockEditor.empty"),
      });
      this.renderedCode = code;
      return;
    }

    if (!this.previewEl.querySelector("svg")) {
      this.previewEl.addClass("is-message");
      this.previewEl.empty();
      this.previewEl.createDiv({
        cls: "mermaid-scribe-md-block-loading",
        text: t("blockEditor.loading"),
      });
    }

    // Render/measure in an offscreen 800px-wide staging box outside the
    // zoomed canvas, so the measured size is the unzoomed baseline.
    const staging = createDiv({ cls: "mermaid-scribe-md-block-staging" });
    this.panelEl.appendChild(staging);
    try {
      await renderMermaidInto(
        this.plugin,
        staging,
        code,
        "",
        this.plugin,
        { themeSource: "obsidian" },
      );
    } catch (error) {
      staging.remove();
      if (this.destroyed || token !== this.renderToken) return;
      this.resetPreviewView();
      this.previewEl.addClass("is-message");
      this.previewEl.empty();
      this.previewEl.createDiv({
        cls: "mermaid-scribe-error",
        text: String(error),
      });
      this.renderedCode = code;
      this.schedulePosition();
      return;
    }

    if (this.destroyed || token !== this.renderToken) {
      staging.remove();
      return;
    }
    const svg = staging.querySelector("svg");
    if (!svg) {
      staging.remove();
      this.resetPreviewView();
      this.previewEl.addClass("is-message");
      this.previewEl.empty();
      this.previewEl.createDiv({
        cls: "mermaid-scribe-error",
        text: "Invalid SVG from Mermaid renderer.",
      });
      this.renderedCode = code;
      this.schedulePosition();
      return;
    }

    const keepView = this.viewInitialized && this.diagramSvgEl !== null;
    const measured = this.pinDiagramSize(svg);
    this.diagramSvgEl = svg;
    this.previewEl.removeClass("is-message");
    this.previewEl.empty();
    this.previewEl.appendChild(svg);
    staging.remove();

    if (keepView && measured) {
      this.applyViewportTransform();
    } else {
      this.viewInitialized = false;
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
      if (!measured) {
        this.diagramWidth = 0;
        this.diagramHeight = 0;
      }
      this.fitToWindow();
      if (!this.viewInitialized) this.applyViewportTransform();
    }
    this.renderedCode = code;
    this.schedulePosition();
  }

  private pinDiagramSize(svg: SVGSVGElement): boolean {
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
    if (!width || !height) return false;
    // Drop Mermaid's inline size caps only; the rest of the inline style
    // (theme variables) must stay.
    svg.style.removeProperty("max-width");
    svg.style.removeProperty("max-height");
    svg.style.width = `${width}px`;
    svg.style.height = `${height}px`;
    this.diagramWidth = width;
    this.diagramHeight = height;
    return true;
  }

  /** Drag-to-pan inside the floating preview. */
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

  private zoomAtPoint(factor: number, pointX: number, pointY: number): void {
    if (!this.diagramWidth || !this.diagramHeight) return;
    const next = Math.min(8, Math.max(0.1, this.zoom * factor));
    if (next === this.zoom) return;
    this.panX = pointX - (pointX - this.panX) * (next / this.zoom);
    this.panY = pointY - (pointY - this.panY) * (next / this.zoom);
    this.zoom = next;
    this.applyViewportTransform();
  }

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
    this.clampPan();
    this.previewEl.style.zoom = String(this.zoom);
    this.previewEl.style.transform = `translate(${this.panX / this.zoom}px, ${this.panY / this.zoom}px)`;
    if (this.zoomLabelEl) {
      this.zoomLabelEl.setText(`${Math.round(this.zoom * 100)}%`);
    }
  }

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

  private fitToWindow(): void {
    const viewport = this.viewportEl;
    const width = this.diagramWidth;
    const height = this.diagramHeight;
    if (
      !viewport ||
      !width ||
      !height ||
      !viewport.clientWidth ||
      !viewport.clientHeight
    ) {
      return;
    }
    const pad = 12;
    const availW = Math.max(1, viewport.clientWidth - pad * 2);
    const availH = Math.max(1, viewport.clientHeight - pad * 2);
    const scale = Math.max(0.1, Math.min(1, availW / width, availH / height));
    this.zoom = scale;
    this.panX = (viewport.clientWidth - width * scale) / 2;
    this.panY = (viewport.clientHeight - height * scale) / 2;
    this.viewInitialized = true;
    this.applyViewportTransform();
  }

  private serializeDiagramSvg(): string | null {
    const svg = this.diagramSvgEl;
    if (!svg) return null;
    const clone = svg.cloneNode(true) as SVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
    clone.style.removeProperty("max-width");
    clone.style.removeProperty("max-height");
    clone.style.width = `${this.diagramWidth || svg.clientWidth || 800}px`;
    clone.style.height = this.diagramHeight
      ? `${this.diagramHeight}px`
      : "auto";
    return new XMLSerializer().serializeToString(clone);
  }

  private openExportModal(): void {
    const svg = this.serializeDiagramSvg();
    if (!svg) {
      new Notice(t("export.empty"));
      return;
    }
    const file = this.plugin.app.workspace.getActiveFile();
    const baseName = file?.basename ?? "diagram";
    new ExportModal(this.plugin.app, svg, baseName, (options) => {
      void exportDiagram({
        app: this.plugin.app,
        svg,
        options,
        defaultPath: (kind) =>
          defaultPathBesideFile(this.plugin.app, file?.path, baseName, kind),
        folder: file?.parent?.path ?? "",
        baseName,
      });
    }).open();
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelTimer();
    this.renderToken++;
    if (this.positionFrame !== null) {
      window.cancelAnimationFrame(this.positionFrame);
      this.positionFrame = null;
    }
    this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
    this.view.dom.removeEventListener("focusin", this.onFocusChange);
    this.view.dom.removeEventListener("focusout", this.onFocusChange);
    window.removeEventListener("resize", this.onWindowResize);
    this.resizeObserver.disconnect();
    if (this.cssRef) {
      this.plugin.app.workspace.offref(this.cssRef);
      this.cssRef = null;
    }
    if (this.activeLeafRef) {
      this.plugin.app.workspace.offref(this.activeLeafRef);
      this.activeLeafRef = null;
    }
    if (this.layoutRef) {
      this.plugin.app.workspace.offref(this.layoutRef);
      this.layoutRef = null;
    }
    this.copyControl?.destroy();
    this.copyControl = null;
    this.toggleEl.remove();
    this.panelEl.remove();
    activeControllers.delete(this);
  }
}

class BlockUiWidget extends WidgetType {
  constructor(
    private readonly plugin: MermaidScribePlugin,
    private readonly code: string,
    private readonly quoteDepth: number,
    private readonly fenceFrom: number,
    private readonly fenceTo: number,
  ) {
    super();
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof BlockUiWidget &&
      other.plugin === this.plugin &&
      other.code === this.code &&
      other.quoteDepth === this.quoteDepth &&
      other.fenceFrom === this.fenceFrom &&
      other.fenceTo === this.fenceTo
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const root = createDiv({ cls: "mermaid-scribe-md-editor" });
    const controller = new MarkdownBlockController(
      root,
      this.plugin,
      view,
      this.quoteDepth,
      this.fenceFrom,
      this.fenceTo,
      this.code,
    );
    controllers.set(root, controller);
    activeControllers.add(controller);
    return root;
  }

  override updateDOM(dom: HTMLElement, view: EditorView, from: this): boolean {
    const controller = controllers.get(dom);
    if (
      !controller ||
      controller.plugin !== this.plugin ||
      controller.quoteDepth !== this.quoteDepth ||
      from.quoteDepth !== this.quoteDepth
    ) {
      return false;
    }
    controller.updateGeometry(view, this.fenceFrom, this.fenceTo);
    controller.setCode(this.code);
    return true;
  }

  override destroy(dom: HTMLElement): void {
    const controller = controllers.get(dom);
    if (controller) {
      controller.destroy();
      controllers.delete(dom);
    }
  }
}

function buildDecorations(
  state: EditorState,
  plugin: MermaidScribePlugin,
): DecorationSet {
  const doc = state.doc;
  const selection = state.selection.main;
  const lineIndex = doc.lineAt(selection.head).number - 1;
  const fence = getCachedMermaidFences(doc).find(
    (item) => lineIndex >= item.startLine && lineIndex <= item.endLine,
  );
  if (!fence) return Decoration.none;

  const lines: string[] = [];
  for (let line = fence.contentStartLine; line <= fence.contentEndLine; line++) {
    lines.push(
      stripQuotePrefix(doc.line(line + 1).text, fence.quoteDepth).rest,
    );
  }
  const widget = new BlockUiWidget(
    plugin,
    lines.join("\n"),
    fence.quoteDepth,
    fence.from,
    fence.to,
  );
  const endLine = doc.line(fence.endLine + 1);
  const ranges: Array<Range<Decoration>> = [
    Decoration.widget({ widget, block: true, side: 1 }).range(endLine.to),
  ];
  return Decoration.set(ranges, true);
}

/**
 * Markdown-editor interface for mermaid code blocks: while the cursor is
 * inside a fence, a 代码 / 预览 toggle floats at the code block's top-right
 * corner; in preview mode the diagram renders into a floating panel on the
 * right using Obsidian's native Mermaid renderer, with export and zoom/pan
 * controls matching the `.mmd` preview, updating as you type.
 *
 * Block decorations are only allowed from state fields (not view plugins).
 */
export function mdBlockEditorUi(plugin: MermaidScribePlugin): Extension {
  const field = StateField.define<DecorationSet>({
    create(state) {
      return buildDecorations(state, plugin);
    },
    update(value, tr) {
      if (tr.docChanged || tr.selection) {
        return buildDecorations(tr.state, plugin);
      }
      return value;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  return field;
}
