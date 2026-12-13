import type { App } from "obsidian";
import type { EditorView } from "@codemirror/view";
import {
  ColorFormat,
  formatColor,
  formatColorComponents,
  QUICK_FILLS,
  QUICK_STROKES,
} from "../colors";
import { ColorPickerModal } from "../modals/color-picker-modal";
import { t } from "../i18n";

interface OpenColorMenuOptions {
  app: App;
  view: EditorView;
  /** Insertion position (the `#` was consumed, or right after the `(`). */
  pos: number;
  format: ColorFormat;
  mode: "full" | "components";
  showManualHash?: boolean;
}

let activeMenu: { destroy(): void } | null = null;

export function closeColorMenu(): void {
  if (activeMenu) {
    const menu = activeMenu;
    activeMenu = null;
    menu.destroy();
  }
}

function placeMenu(dom: HTMLElement, view: EditorView, pos: number): void {
  const coords = view.coordsAtPos(pos);
  if (!coords) return;

  const margin = 8;
  dom.setCssProps({
    left: `${Math.max(margin, Math.min(coords.left, window.innerWidth - 240))}px`,
    top: `${coords.bottom + 4}px`,
  });

  const rect = dom.getBoundingClientRect();
  if (rect.bottom > window.innerHeight - margin) {
    dom.setCssProps({ top: `${Math.max(margin, coords.top - rect.height - 4)}px` });
  }
  if (rect.right > window.innerWidth - margin) {
    dom.setCssProps({ left: `${Math.max(margin, window.innerWidth - rect.width - margin)}px` });
  }
}

/**
 * Floating color swatch menu shared by Markdown notes and the `.mmd` view.
 * Rendered on `activeDocument.body` (not as a CodeMirror tooltip) so clicks are not
 * swallowed or dismissed by the editor's tooltip handling.
 */
export function openColorMenu(options: OpenColorMenuOptions): void {
  closeColorMenu();

  const { app, view, pos, format, mode } = options;

  const dom = activeDocument.body.createDiv({ cls: "mermaid-scribe-color-menu" });

  const insertText = (insert: string, cursorExtra = 0) => {
    closeColorMenu();
    // Replace the current selection when there is one (e.g. a snippet
    // placeholder selected by the user before typing `#`).
    const selection = view.state.selection.main;
    const from = selection.empty ? pos : Math.min(pos, selection.from);
    const to = selection.empty ? pos : Math.max(pos, selection.to);
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length + cursorExtra },
    });
    view.focus();
  };

  const pick = (hex: string, alpha?: number) => {
    if (mode === "components") {
      const components = formatColorComponents(hex, format, alpha ?? 1);
      const next = view.state.sliceDoc(pos, pos + 1);
      const insert = next === ")" ? components : `${components})`;
      insertText(insert, next === ")" ? 1 : 0);
      return;
    }

    const effective: ColorFormat =
      alpha !== undefined && alpha < 1 ? "rgba" : format;
    const value = formatColor(hex, effective, alpha ?? 1);
    insertText(effective === "hex" ? value.toUpperCase() : value);
  };

  const quick = dom.createDiv({ cls: "mermaid-scribe-color-menu-quick" });
  QUICK_FILLS.forEach((fill, index) => {
    const swatch = quick.createEl("button", {
      cls: "mermaid-scribe-color-menu-swatch",
      attr: { type: "button", "aria-label": fill },
    });
    swatch.setCssProps({
      "--ms-fill": fill,
      "--ms-stroke": QUICK_STROKES[index] ?? fill,
    });
    swatch.addEventListener("mousedown", (event) => event.preventDefault());
    swatch.addEventListener("click", () => pick(fill));
  });

  const actions = dom.createDiv({ cls: "mermaid-scribe-color-menu-actions" });

  const more = actions.createEl("button", {
    text: t("color.moreColors"),
    attr: { type: "button" },
  });
  more.addEventListener("mousedown", (event) => event.preventDefault());
  more.addEventListener("click", () => {
    closeColorMenu();
    new ColorPickerModal(app, "", pick).open();
  });

  if (options.showManualHash) {
    const manual = actions.createEl("button", {
      text: t("color.literalHash"),
      attr: { type: "button" },
    });
    manual.addEventListener("mousedown", (event) => event.preventDefault());
    manual.addEventListener("click", () => insertText("#"));
  }

  const onMouseDown = (event: MouseEvent) => {
    if (!dom.contains(event.target as Node)) closeColorMenu();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      closeColorMenu();
      return;
    }
    if (
      event.key.length === 1 ||
      event.key === "Backspace" ||
      event.key === "Enter" ||
      event.key === "Tab"
    ) {
      closeColorMenu();
    }
  };
  const onScroll = () => closeColorMenu();
  const onResize = () => closeColorMenu();

  activeDocument.addEventListener("mousedown", onMouseDown, true);
  window.addEventListener("keydown", onKeyDown, true);
  view.scrollDOM.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onResize);

  activeMenu = {
    destroy() {
      activeDocument.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      view.scrollDOM.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      dom.remove();
    },
  };

  placeMenu(dom, view, pos);
}
