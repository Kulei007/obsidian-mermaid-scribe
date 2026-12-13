import type { EditorView } from "@codemirror/view";
import { applySnippetInView } from "./snippets";

export interface FrontmatterMenuItem {
  label: string;
  insert: string;
  name?: string;
  detail?: string;
  /** Follow-up candidates opened right after this item is applied. */
  values?: FrontmatterMenuItem[];
  /** Snippet template applied instead of `insert` (placeholder chaining). */
  snippet?: string;
  /** Custom apply behavior (chained flows like note / rect). */
  run?: (view: EditorView, pos: number) => void;
}

export interface FrontmatterMenuOptions {
  /** Tab applies the active item instead of closing the menu. */
  tabApplies?: boolean;
}

let activeMenu: { destroy(): void } | null = null;
let insertGuardUntil = 0;

/** True shortly after a menu selection, so completion does not reopen itself. */
export function isInsertGuardActive(): boolean {
  return Date.now() < insertGuardUntil;
}

export function closeFrontmatterMenu(): void {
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
    left: `${Math.max(margin, Math.min(coords.left, window.innerWidth - 220))}px`,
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
 * Floating key/value menu for the `--- ... ---` block, opened from Tab.
 * Supports arrow-key navigation and Enter (mouse works too).
 */
export function openFrontmatterMenu(
  view: EditorView,
  pos: number,
  items: FrontmatterMenuItem[],
  options: FrontmatterMenuOptions = {},
): boolean {
  if (items.length === 0) return false;
  closeFrontmatterMenu();

  const dom = activeDocument.body.createDiv({ cls: "mermaid-scribe-fm-menu" });

  let activeIndex = 0;

  const apply = (item: FrontmatterMenuItem) => {
    closeFrontmatterMenu();
    insertGuardUntil = Date.now() + 150;
    if (item.run) {
      item.run(view, pos);
      return;
    }
    if (item.snippet) {
      applySnippetInView(view, pos, item.snippet);
      return;
    }
    const anchor = pos + item.insert.length;
    view.dispatch({
      changes: { from: pos, insert: item.insert },
      selection: { anchor },
    });
    view.focus();
    // PlantUML-style chaining: a key with known values immediately offers
    // its value candidates (Tab accepts in this follow-up menu).
    if (item.values && item.values.length > 0) {
      openFrontmatterMenu(view, anchor, item.values, { tabApplies: true });
    }
  };

  const buttons: HTMLElement[] = [];
  const setActive = (index: number) => {
    activeIndex = (index + items.length) % items.length;
    buttons.forEach((button, i) =>
      button.toggleClass("is-active", i === activeIndex),
    );
  };

  items.forEach((item, index) => {
    const button = dom.createEl("button", {
      cls: "mermaid-scribe-fm-item",
      attr: { type: "button" },
    });
    const row = button.createDiv({ cls: "mermaid-scribe-suggest-row" });
    row.createSpan({ cls: "mermaid-scribe-suggest-label", text: item.label });
    if (item.name) {
      row.createSpan({ cls: "mermaid-scribe-suggest-name", text: item.name });
    }
    if (item.detail) {
      button.createDiv({ cls: "mermaid-scribe-suggest-type", text: item.detail });
    }
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("mouseenter", () => setActive(index));
    button.addEventListener("click", () => apply(item));
    buttons.push(button);
  });
  setActive(0);

  const onMouseDown = (event: MouseEvent) => {
    if (!dom.contains(event.target as Node)) closeFrontmatterMenu();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      closeFrontmatterMenu();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive(activeIndex + 1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive(activeIndex - 1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      apply(items[activeIndex]);
      return;
    }
    if (event.key === "Tab") {
      if (options.tabApplies) {
        event.preventDefault();
        apply(items[activeIndex]);
        return;
      }
      // Close and let the editor keymap indent and re-open the menu.
      closeFrontmatterMenu();
      return;
    }
    if (event.key.length === 1 || event.key === "Backspace") {
      closeFrontmatterMenu();
    }
  };
  const onScroll = () => closeFrontmatterMenu();
  const onResize = () => closeFrontmatterMenu();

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
  return true;
}
