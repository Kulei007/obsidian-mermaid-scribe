import type { EventRef } from "obsidian";
import { setIcon } from "obsidian";
import { EditorState, Extension, Range, StateField } from "@codemirror/state";
import {
  Decoration,
  DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";
import type MermaidScribePlugin from "../main";
import { t } from "../i18n";
import { renderMermaidInto } from "../rendering/diagram-render";
import { getCachedMermaidFences, stripQuotePrefix } from "./mermaid-fence";

export type MarkdownBlockMode = "code" | "preview";

const controllers = new WeakMap<HTMLElement, MarkdownBlockController>();
const activeControllers = new Set<MarkdownBlockController>();

class MarkdownBlockController {
  private readonly toggleEl: HTMLElement;
  private readonly segEl: HTMLElement;
  private readonly panelEl: HTMLElement;
  private readonly previewEl: HTMLElement;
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
    this.previewEl = this.panelEl.createDiv({
      cls: "mermaid-scribe-md-block-preview",
    });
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
  }

  private async render(): Promise<void> {
    if (this.destroyed) return;
    const code = this.code.trim();
    const token = ++this.renderToken;

    if (!code) {
      this.previewEl.empty();
      this.previewEl.createDiv({
        cls: "mermaid-scribe-md-block-empty",
        text: t("blockEditor.empty"),
      });
      this.renderedCode = code;
      return;
    }

    if (!this.previewEl.querySelector("svg")) {
      this.previewEl.empty();
      this.previewEl.createDiv({
        cls: "mermaid-scribe-md-block-loading",
        text: t("blockEditor.loading"),
      });
    }

    const staging = createDiv({ cls: "mermaid-scribe-md-block-staging" });
    this.previewEl.appendChild(staging);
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
      this.previewEl.empty();
      this.previewEl.createDiv({
        cls: "mermaid-scribe-error",
        text: String(error),
      });
      this.renderedCode = code;
      return;
    }

    if (this.destroyed || token !== this.renderToken) {
      staging.remove();
      return;
    }
    staging.classList.remove("mermaid-scribe-md-block-staging");
    this.previewEl.empty();
    this.previewEl.appendChild(staging);
    this.renderedCode = code;
    this.schedulePosition();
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
 * inside a fence, a 仅代码 / 实时预览 toggle floats at the code block's
 * top-right corner; in live preview mode the diagram renders into a floating
 * panel on the right using Obsidian's native Mermaid renderer, updating as
 * you type.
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
