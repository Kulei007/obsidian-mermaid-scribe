import { t } from "../i18n";
import { createCopyControl, type CopyControlHandle } from "./copy-control";
import { serializeSvgForExport } from "./fullscreen-export";

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;

const HOST_CLASS = "mermaid-scribe-fs-host";
const BUTTON_CLASS = "mermaid-scribe-fullscreen-btn";

const ICON_PATHS = {
  expand: ["M15 3h6v6", "M9 21H3v-6", "M21 3l-7 7", "M3 21l7-7"],
  download: [
    "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",
    "M7 10l5 5 5-5",
    "M12 15V3",
  ],
  reset: [
    "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8",
    "M3 3v5h5",
  ],
  close: ["M6 6l12 12", "M18 6L6 18"],
} as const;

interface FitBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ViewerState {
  open: boolean;
  doc: Document;
  win: Window;
  overlay: HTMLElement;
  stage: HTMLElement;
  svgEl: SVGSVGElement;
  sourceSvg: SVGSVGElement;
  trigger: HTMLElement | null;
  pctEl: HTMLElement;
  fit: FitBox | null;
  naturalWidth: number;
  naturalHeight: number;
  s: number;
  tx: number;
  ty: number;
  drag: {
    x: number;
    y: number;
    tx: number;
    ty: number;
    pointerId: number;
  } | null;
  abort: AbortController;
  reducedMotion: boolean;
  copyControl: CopyControlHandle;
}

export interface FullscreenOpenOptions {
  title?: string;
  trigger?: HTMLElement | null;
  /** Opens the export dialog for the diagram shown in fullscreen. */
  onDownload?: (sourceSvg: SVGSVGElement) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function appendSvgIcon(
  parent: HTMLElement,
  paths: readonly string[],
  size: number,
): void {
  const svg = parent.createSvg("svg", {
    attr: {
      viewBox: "0 0 24 24",
      width: String(size),
      height: String(size),
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    },
  });
  for (const d of paths) {
    svg.createSvg("path", { attr: { d } });
  }
}

function createIconButton(
  parent: HTMLElement,
  className: string,
  label: string,
  paths: readonly string[],
  iconSize: number,
): HTMLButtonElement {
  const button = parent.createEl("button", {
    cls: className,
    attr: { type: "button", title: label, "aria-label": label },
  });
  appendSvgIcon(button, paths, iconSize);
  return button;
}

function svgSizeOf(svg: SVGSVGElement): { width: number; height: number } {
  let width = parseFloat(svg.getAttribute("width") ?? "");
  let height = parseFloat(svg.getAttribute("height") ?? "");
  const viewBox = (svg.getAttribute("viewBox") ?? "")
    .split(/[\s,]+/)
    .map(Number);
  if (
    (!Number.isFinite(width) || !Number.isFinite(height)) &&
    viewBox.length === 4 &&
    viewBox.every(Number.isFinite)
  ) {
    width = viewBox[2];
    height = viewBox[3];
  }
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    const rect = svg.getBoundingClientRect();
    width = rect.width || 800;
    height = rect.height || 600;
  }
  return { width, height };
}

function parseCssColor(value: string | null | undefined): [number, number, number] | null {
  if (!value) return null;
  const raw = value.trim().toLowerCase();
  if (raw === "white") return [255, 255, 255];
  if (raw === "black") return [0, 0, 0];
  if (raw.startsWith("#")) {
    const hex = raw.slice(1);
    if ((hex.length === 3 || hex.length === 4) && /^[0-9a-f]+$/.test(hex)) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if ((hex.length === 6 || hex.length === 8) && /^[0-9a-f]+$/.test(hex)) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
    return null;
  }
  const match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(raw);
  if (match) {
    return [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  return null;
}

/** Light-palette diagrams (dark text) get a white card in fullscreen. */
function isLightDiagramPalette(svg: SVGSVGElement): boolean {
  const text = svg.querySelector("text");
  const fill =
    text?.getAttribute("fill") ??
    (text as SVGElement | null)?.style?.fill ??
    "";
  const rgb = parseCssColor(fill);
  if (rgb) {
    const luminance = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
    return luminance < 0.5;
  }
  return !svg.ownerDocument.body.classList.contains("theme-dark");
}

function addWhiteBackground(
  svg: SVGSVGElement,
  fallbackWidth: number,
  fallbackHeight: number,
): void {
  const viewBox = (svg.getAttribute("viewBox") ?? "")
    .split(/[\s,]+/)
    .map(Number);
  const hasViewBox =
    viewBox.length === 4 &&
    viewBox.every(Number.isFinite) &&
    viewBox[2] > 0 &&
    viewBox[3] > 0;
  const rect = svg.createSvg("rect", {
    cls: "mermaid-scribe-fs-bg",
    attr: {
      x: hasViewBox ? String(viewBox[0]) : "0",
      y: hasViewBox ? String(viewBox[1]) : "0",
      width: String(hasViewBox ? viewBox[2] : fallbackWidth),
      height: String(hasViewBox ? viewBox[3] : fallbackHeight),
      fill: "#ffffff",
    },
  });
  svg.insertBefore(rect, svg.firstChild);
}

class DiagramFullscreenViewer {
  private state: ViewerState | null = null;
  private closing: { overlay: HTMLElement; timer: number; win: Window } | null =
    null;

  private finishClosing(): void {
    if (!this.closing) return;
    this.closing.win.clearTimeout(this.closing.timer);
    this.closing.overlay.remove();
    this.closing = null;
  }

  open(sourceSvg: SVGSVGElement, options: FullscreenOpenOptions = {}): void {
    if (this.state?.open) return;
    this.finishClosing();
    const doc = sourceSvg.ownerDocument;
    const win = doc.defaultView;
    if (!win || !doc.body) return;

    const sourceRect = sourceSvg.getBoundingClientRect();
    const { width: naturalWidth, height: naturalHeight } = svgSizeOf(sourceSvg);
    const fit = this.fitSize(win, naturalWidth, naturalHeight);

    const overlay = doc.body.createDiv({
      cls: "mermaid-scribe-fs-lb",
      attr: {
        role: "dialog",
        "aria-modal": "true",
        "aria-hidden": "true",
        "aria-label": t("fullscreen.open"),
      },
    });

    const stage = overlay.createDiv({ cls: "mermaid-scribe-fs-stage" });

    const svgEl = sourceSvg.cloneNode(true) as SVGSVGElement;
    svgEl.classList.add("mermaid-scribe-fs-svg");
    if (isLightDiagramPalette(svgEl)) {
      svgEl.classList.add("is-light-palette");
      addWhiteBackground(svgEl, naturalWidth, naturalHeight);
    }
    overlay.appendChild(svgEl);

    const top = overlay.createDiv({ cls: "mermaid-scribe-fs-top" });
    top.createSpan({
      cls: "mermaid-scribe-fs-title",
      text: options.title?.trim() || "Mermaid",
    });

    const actions = top.createDiv({ cls: "mermaid-scribe-fs-actions" });
    const copyControl = createCopyControl({
      parent: actions,
      variant: "fullscreen",
      getSvg: () => serializeSvgForExport(sourceSvg),
    });
    const downloadBtn = options.onDownload
      ? createIconButton(
          actions,
          "mermaid-scribe-fs-btn mermaid-scribe-fs-download",
          t("toolbar.download"),
          ICON_PATHS.download,
          18,
        )
      : null;
    const resetBtn = createIconButton(
      actions,
      "mermaid-scribe-fs-btn mermaid-scribe-fs-reset",
      t("preview.reset"),
      ICON_PATHS.reset,
      18,
    );
    const closeBtn = createIconButton(
      actions,
      "mermaid-scribe-fs-btn mermaid-scribe-fs-close",
      t("fullscreen.close"),
      ICON_PATHS.close,
      18,
    );

    const hud = overlay.createDiv({ cls: "mermaid-scribe-fs-hud" });
    const pctEl = hud.createEl("b", {
      cls: "mermaid-scribe-fs-pct",
      text: "100%",
    });
    hud.createSpan({ cls: "mermaid-scribe-fs-sep" });
    hud.createSpan({
      cls: "mermaid-scribe-fs-hint-zoom",
      text: t("fullscreen.zoomHint"),
    });
    hud.createSpan({ cls: "mermaid-scribe-fs-sep" });
    hud.createSpan({ text: t("fullscreen.escHint") });

    doc.body.classList.add("mermaid-scribe-fs-lock");

    const reduceMotion = win.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const openDuration = reduceMotion ? 0 : 360;

    const state: ViewerState = {
      open: true,
      doc,
      win,
      overlay,
      stage,
      svgEl,
      sourceSvg,
      trigger: options.trigger ?? null,
      pctEl,
      fit,
      naturalWidth,
      naturalHeight,
      s: 1,
      tx: 0,
      ty: 0,
      drag: null,
      abort: new AbortController(),
      reducedMotion: reduceMotion,
      copyControl,
    };
    this.state = state;
    const { signal } = state.abort;

    svgEl.classList.add("is-instant", "is-hidden-state");
    this.setBox(
      svgEl,
      sourceRect.left,
      sourceRect.top,
      Math.max(1, sourceRect.width),
      Math.max(1, sourceRect.height),
    );
    overlay.classList.add("is-open");
    overlay.setAttribute("aria-hidden", "false");
    closeBtn.focus({ preventScroll: true });
    // Flush the source-size frame before switching to the fitted box so the
    // FLIP transition starts from the inline diagram position.
    svgEl.getBoundingClientRect();
    svgEl.classList.remove("is-instant", "is-hidden-state");
    svgEl.classList.add("is-open-anim");
    this.setBox(svgEl, fit.left, fit.top, fit.width, fit.height);
    win.setTimeout(() => {
      if (this.state === state && state.open) {
        svgEl.classList.remove("is-open-anim");
      }
    }, openDuration + 40);

    overlay.addEventListener(
      "click",
      (event) => {
        if (event.target === overlay || event.target === stage) {
          this.close();
        }
      },
      { signal },
    );
    closeBtn.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.close();
      },
      { signal },
    );
    resetBtn.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.setZoom(state, 1, 0, 0, true);
      },
      { signal },
    );
    const onDownload = options.onDownload;
    if (downloadBtn && onDownload) {
      downloadBtn.addEventListener(
        "click",
        (event) => {
          event.preventDefault();
          event.stopPropagation();
          onDownload(sourceSvg);
        },
        { signal },
      );
    }
    overlay.addEventListener(
      "wheel",
      (event) => {
        if (!state.open) return;
        event.preventDefault();
        const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
        this.zoomAt(
          state,
          event.clientX,
          event.clientY,
          Math.exp(-delta * 0.0015),
          false,
        );
      },
      { passive: false, signal },
    );
    svgEl.addEventListener(
      "pointerdown",
      (event) => {
        if (!state.open || event.button !== 0) return;
        state.drag = {
          x: event.clientX,
          y: event.clientY,
          tx: state.tx,
          ty: state.ty,
          pointerId: event.pointerId,
        };
        try {
          svgEl.setPointerCapture(event.pointerId);
        } catch {
          // Pointer capture is best-effort (synthetic events lack active pointers).
        }
        svgEl.classList.add("is-instant", "is-drag");
        svgEl.classList.remove("is-open-anim", "is-resize-anim");
      },
      { signal },
    );
    svgEl.addEventListener(
      "pointermove",
      (event) => {
        const drag = state.drag;
        if (!state.open || !drag) return;
        state.tx = drag.tx + event.clientX - drag.x;
        state.ty = drag.ty + event.clientY - drag.y;
        this.applyViewBox(state);
      },
      { signal },
    );
    const endDrag = (event: PointerEvent) => {
      if (!state.drag) return;
      state.drag = null;
      svgEl.classList.remove("is-drag");
      try {
        svgEl.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore release failures when capture was not acquired.
      }
    };
    svgEl.addEventListener("pointerup", endDrag, { signal });
    svgEl.addEventListener("pointercancel", endDrag, { signal });
    svgEl.addEventListener(
      "dblclick",
      (event) => {
        event.preventDefault();
        if (state.s > 1.01) {
          this.setZoom(state, 1, 0, 0, true);
        } else {
          this.zoomAt(state, event.clientX, event.clientY, 2, true);
        }
      },
      { signal },
    );
    doc.addEventListener(
      "keydown",
      (event) => {
        if (!state.open) return;
        // A dialog opened from fullscreen (for example the export dialog)
        // owns the keyboard while it is up. Obsidian's modal scope handles
        // Escape first (preventDefault + removing the modal), so honor that
        // as well as any modal still in the DOM.
        if (event.defaultPrevented || doc.querySelector(".modal-container")) {
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          this.close();
        } else if (event.key === "+" || event.key === "=") {
          event.preventDefault();
          this.zoomAt(
            state,
            win.innerWidth / 2,
            win.innerHeight / 2,
            1.25,
            true,
          );
        } else if (event.key === "-") {
          event.preventDefault();
          this.zoomAt(state, win.innerWidth / 2, win.innerHeight / 2, 0.8, true);
        } else if (event.key === "0") {
          event.preventDefault();
          this.setZoom(state, 1, 0, 0, true);
        }
      },
      { signal },
    );
    win.addEventListener(
      "resize",
      () => {
        if (!state.open || !state.fit) return;
        const nextFit = this.fitSize(win, state.naturalWidth, state.naturalHeight);
        state.fit = nextFit;
        state.s = 1;
        state.tx = 0;
        state.ty = 0;
        svgEl.classList.remove(
          "is-instant",
          "is-open-anim",
          "is-close-anim",
        );
        svgEl.classList.add("is-resize-anim");
        this.setBox(svgEl, nextFit.left, nextFit.top, nextFit.width, nextFit.height);
        pctEl.textContent = "100%";
        win.setTimeout(() => {
          svgEl.classList.remove("is-resize-anim");
        }, 220);
      },
      { signal },
    );
  }

  close(): void {
    const state = this.state;
    if (!state || !state.open) return;
    state.open = false;
    state.abort.abort();
    state.copyControl.destroy();
    this.state = null;
    this.finishClosing();

    const { doc, win } = state;
    const svgEl = state.svgEl;
    const reduceMotion = state.reducedMotion;
    const duration = reduceMotion ? 0 : 260;
    svgEl.classList.remove(
      "is-drag",
      "is-instant",
      "is-open-anim",
      "is-resize-anim",
    );
    svgEl.classList.add("is-close-anim", "is-hidden-state");
    state.overlay.classList.add("is-closing");
    state.overlay.classList.remove("is-open");
    state.overlay.setAttribute("aria-hidden", "true");
    doc.body.classList.remove("mermaid-scribe-fs-lock");

    const rect = state.sourceSvg.isConnected
      ? state.sourceSvg.getBoundingClientRect()
      : null;
    if (rect && rect.width > 0 && rect.height > 0) {
      this.setBox(svgEl, rect.left, rect.top, rect.width, rect.height);
    } else if (state.fit) {
      const targetScale = Math.max(0.1, state.s * 0.9);
      this.applyViewBox(state, targetScale, state.tx, state.ty);
    }
    state.trigger?.focus?.({ preventScroll: true });

    const timer = win.setTimeout(() => {
      state.overlay.remove();
      if (this.closing?.overlay === state.overlay) {
        this.closing = null;
      }
    }, duration + 60);
    this.closing = { overlay: state.overlay, timer, win };
  }

  /** Closes any open overlay immediately (used on plugin unload). */
  dispose(): void {
    const state = this.state;
    if (state) {
      state.open = false;
      state.abort.abort();
      state.copyControl.destroy();
      state.overlay.remove();
      state.doc.body.classList.remove("mermaid-scribe-fs-lock");
      this.state = null;
    }
    this.finishClosing();
  }

  private fitSize(
    win: Window,
    naturalWidth: number,
    naturalHeight: number,
  ): FitBox {
    const padX = win.innerWidth < 640 ? 14 : 56;
    const availW = Math.max(1, win.innerWidth - padX * 2);
    const availH = Math.max(1, win.innerHeight - 128);
    const ratio = Math.min(availW / naturalWidth, availH / naturalHeight);
    const width = naturalWidth * ratio;
    const height = naturalHeight * ratio;
    return {
      left: (win.innerWidth - width) / 2,
      top: 64 + (availH - height) / 2,
      width,
      height,
    };
  }

  private setBox(
    el: SVGSVGElement,
    left: number,
    top: number,
    width: number,
    height: number,
  ): void {
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.width = `${width}px`;
    el.style.height = `${height}px`;
  }

  /**
   * Renders the zoomed diagram by sizing the SVG to its actual zoomed
   * dimensions (no CSS transform scale) so the vector content is re-rasterized
   * sharply at every zoom level.
   */
  private applyViewBox(
    state: ViewerState,
    scale = state.s,
    tx = state.tx,
    ty = state.ty,
  ): void {
    const fit = state.fit;
    if (!fit) return;
    const width = fit.width * scale;
    const height = fit.height * scale;
    const left = fit.left + fit.width / 2 + tx - width / 2;
    const top = fit.top + fit.height / 2 + ty - height / 2;
    this.setBox(state.svgEl, left, top, width, height);
  }

  private setZoom(
    state: ViewerState,
    scale: number,
    tx: number,
    ty: number,
    animate: boolean,
  ): void {
    const el = state.svgEl;
    state.s = scale;
    state.tx = tx;
    state.ty = ty;
    if (animate) {
      el.classList.remove("is-instant", "is-open-anim", "is-resize-anim");
    } else {
      el.classList.add("is-instant");
    }
    this.applyViewBox(state);
    state.pctEl.textContent = `${Math.round(scale * 100)}%`;
  }

  private zoomAt(
    state: ViewerState,
    clientX: number,
    clientY: number,
    factor: number,
    animate: boolean,
  ): void {
    const fit = state.fit;
    if (!fit) return;
    const nextScale = clamp(state.s * factor, MIN_SCALE, MAX_SCALE);
    if (nextScale === state.s) return;
    const ratio = nextScale / state.s;
    const centerX = fit.left + fit.width / 2 + state.tx;
    const centerY = fit.top + fit.height / 2 + state.ty;
    const nextCenterX = clientX + (centerX - clientX) * ratio;
    const nextCenterY = clientY + (centerY - clientY) * ratio;
    this.setZoom(
      state,
      nextScale,
      nextCenterX - fit.left - fit.width / 2,
      nextCenterY - fit.top - fit.height / 2,
      animate,
    );
  }
}

const viewer = new DiagramFullscreenViewer();

export function openFullscreenDiagram(
  sourceSvg: SVGSVGElement,
  options: FullscreenOpenOptions = {},
): void {
  viewer.open(sourceSvg, options);
}

export function closeFullscreenDiagram(): void {
  viewer.dispose();
}

export function removeFullscreenButton(host: HTMLElement): void {
  host
    .querySelectorAll(":scope > .mermaid-scribe-fullscreen-btn")
    .forEach((node) => node.remove());
  if (!host.querySelector(":scope > .mermaid-scribe-fullscreen-btn")) {
    host.classList.remove(HOST_CLASS);
  }
}

/**
 * Adds the hover fullscreen button to a rendered diagram host (the parent of
 * Obsidian's `.mermaid` block or an `.mermaid-scribe-embed` container).
 */
export function mountFullscreenButton(
  host: HTMLElement,
  getSvg: () => SVGSVGElement | null,
  title?: string,
  onDownload?: (sourceSvg: SVGSVGElement) => void,
): HTMLButtonElement {
  removeFullscreenButton(host);
  const label = t("fullscreen.open");
  host.classList.add(HOST_CLASS);
  const button = createIconButton(
    host,
    BUTTON_CLASS,
    label,
    ICON_PATHS.expand,
    16,
  );
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const svg = getSvg();
    if (svg) {
      openFullscreenDiagram(svg, { title, trigger: button, onDownload });
    }
  });
  return button;
}
