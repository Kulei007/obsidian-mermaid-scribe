import type { EditorView } from "@codemirror/view";

export interface FrontmatterMenuItem {
  label: string;
  insert: string;
  name?: string;
  detail?: string;
}

let activeMenu: { destroy(): void } | null = null;
let insertGuardUntil = 0;

/** True once right after the menu inserted text (skip the resulting doc change). */
export function consumeInsertGuard(): boolean {
  if (Date.now() < insertGuardUntil) {
    insertGuardUntil = 0;
    return true;
  }
  return false;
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
  dom.style.left = `${Math.max(margin, Math.min(coords.left, window.innerWidth - 220))}px`;
  dom.style.top = `${coords.bottom + 4}px`;

  const rect = dom.getBoundingClientRect();
  if (rect.bottom > window.innerHeight - margin) {
    dom.style.top = `${Math.max(margin, coords.top - rect.height - 4)}px`;
  }
  if (rect.right > window.innerWidth - margin) {
    dom.style.left = `${Math.max(margin, window.innerWidth - rect.width - margin)}px`;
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
): boolean {
  if (items.length === 0) return false;
  closeFrontmatterMenu();

  const dom = document.body.createDiv({ cls: "mermaid-scribe-fm-menu" });

  let activeIndex = 0;

  const apply = (item: FrontmatterMenuItem) => {
    closeFrontmatterMenu();
    insertGuardUntil = Date.now() + 150;
    view.dispatch({
      changes: { from: pos, insert: item.insert },
      selection: { anchor: pos + item.insert.length },
    });
    view.focus();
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

  document.addEventListener("mousedown", onMouseDown, true);
  window.addEventListener("keydown", onKeyDown, true);
  view.scrollDOM.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onResize);

  activeMenu = {
    destroy() {
      document.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      view.scrollDOM.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      dom.remove();
    },
  };

  placeMenu(dom, view, pos);
  return true;
}
