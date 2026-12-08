import {
  Extension,
  Prec,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  EditorView,
  keymap,
  showTooltip,
  Tooltip,
  TooltipView,
} from "@codemirror/view";
import { isInMermaidContent } from "./mermaid-fence";
import { ColorPickerModal } from "../modals/color-picker-modal";
import {
  ColorFormat,
  detectColorFormat,
  formatColor,
  QUICK_FILLS,
  QUICK_STROKES,
} from "../colors";
import { t } from "../i18n";
import type MermaidScribePlugin from "../main";

const setColorMenu = StateEffect.define<Tooltip | null>();

const colorMenuField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setColorMenu)) value = effect.value;
    }
    if (value && (tr.docChanged || tr.selection)) return null;
    return value;
  },
});

function insertColor(view: EditorView, pos: number, insert: string): void {
  view.dispatch({
    changes: { from: pos, insert },
    selection: { anchor: pos + insert.length },
    effects: setColorMenu.of(null),
  });
  view.focus();
}

function createColorMenuView(
  view: EditorView,
  plugin: MermaidScribePlugin,
  pos: number,
  format: ColorFormat,
): TooltipView {
  const dom = document.createElement("div");
  dom.className = "mermaid-scribe-color-menu";

  const quick = dom.createDiv({ cls: "mermaid-scribe-color-menu-quick" });
  QUICK_FILLS.forEach((fill, index) => {
    const swatch = quick.createEl("button", {
      cls: "mermaid-scribe-color-menu-swatch",
      attr: { type: "button", "aria-label": fill },
    });
    swatch.style.backgroundColor = fill;
    swatch.style.borderColor = QUICK_STROKES[index] ?? fill;
    swatch.addEventListener("click", () =>
      insertColor(view, pos, formatColor(fill, format)),
    );
  });

  const actions = dom.createDiv({ cls: "mermaid-scribe-color-menu-actions" });
  const more = actions.createEl("button", {
    text: t("color.moreColors"),
    attr: { type: "button" },
  });
  more.addEventListener("click", () => {
    view.dispatch({ effects: setColorMenu.of(null) });
    new ColorPickerModal(plugin.app, "", (hex, alpha) => {
      const effective: ColorFormat =
        alpha !== undefined && alpha < 1 ? "rgba" : format;
      insertColor(view, pos, formatColor(hex, effective, alpha ?? 1));
    }).open();
  });

  const literal = actions.createEl("button", {
    text: t("color.literalHash"),
    attr: { type: "button" },
  });
  literal.addEventListener("click", () => insertColor(view, pos, "#"));

  const hide = () => {
    if (view.dom.isConnected) {
      view.dispatch({ effects: setColorMenu.of(null) });
    }
  };
  const onMouseDown = (event: MouseEvent) => {
    if (!dom.contains(event.target as Node)) hide();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") hide();
  };

  return {
    dom,
    mount() {
      document.addEventListener("mousedown", onMouseDown, true);
      view.dom.addEventListener("keydown", onKeyDown, true);
    },
    destroy() {
      document.removeEventListener("mousedown", onMouseDown, true);
      view.dom.removeEventListener("keydown", onKeyDown, true);
    },
  };
}

/**
 * Obsidian's built-in tag suggester wins over plugin EditorSuggests for `#`,
 * so the `#` key inside mermaid fences opens a small swatch menu instead
 * (never inserting `#`, which would trigger the tag popup). The menu offers
 * draw.io quick styles, the full color picker, and a manual `#` entry.
 */
export function mdColorPickerKeymap(plugin: MermaidScribePlugin): Extension {
  return [
    colorMenuField,
    showTooltip.compute([colorMenuField], (state) =>
      state.field(colorMenuField),
    ),
    Prec.highest(
      keymap.of([
        {
          key: "#",
          run: (view) => {
            const selection = view.state.selection.main;
            if (!selection.empty) return false;
            const pos = selection.from;
            if (!isInMermaidContent(view.state, pos)) return false;

            const line = view.state.doc.lineAt(pos);
            const format = detectColorFormat(
              line.text.slice(0, pos - line.from),
            );

            const tooltip: Tooltip = {
              pos,
              create: (tooltipView) =>
                createColorMenuView(tooltipView, plugin, pos, format),
            };
            view.dispatch({ effects: setColorMenu.of(tooltip) });
            return true;
          },
        },
      ]),
    ),
  ];
}
