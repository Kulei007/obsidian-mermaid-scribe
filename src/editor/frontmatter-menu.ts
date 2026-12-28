import type { EditorView } from "@codemirror/view";
import { ViewPlugin } from "@codemirror/view";
import type { ViewUpdate } from "@codemirror/view";
import type { Extension } from "@codemirror/state";
import { applySnippetInView } from "./snippets";
import {
  rankCompletionCandidates,
  type CompletionCandidate,
} from "./completion-model";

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
  /** Extra text used by the shared filter/ranking model. */
  matchText?: string;
  /** Unified ordering; smaller comes first within the same match score. */
  priority?: number;
  /** Source-list order used as the final ordering tie breaker. */
  order?: number;
}

export interface FrontmatterMenuOptions {
  /** Tab applies the active item instead of closing the menu. */
  tabApplies?: boolean;
  /** Reopen with a prefix filter when the user keeps typing (code menus). */
  filterable?: boolean;
  /** Number of typed prefix characters before `pos` replaced on apply. */
  replaceBefore?: number;
  /** Original word start for the filter session (set on reopen). */
  filterAnchor?: number;
  /** Full candidate list for the filter session (set on reopen). */
  filterItems?: FrontmatterMenuItem[];
  /** Replace a specific editor range instead of a prefix before `pos`. */
  replaceRange?: { from: number; to: number };
}

interface FilterSession {
  view: EditorView;
  anchor: number;
  items: FrontmatterMenuItem[];
  tabApplies?: boolean;
}

let activeMenu: { view: EditorView; destroy(): void } | null = null;
let filterSession: FilterSession | null = null;
let insertGuardUntil = 0;
let optionIdCounter = 0;

/** True shortly after a menu selection, so completion does not reopen itself. */
export function isInsertGuardActive(): boolean {
  return Date.now() < insertGuardUntil;
}

/** True while a filterable floating menu session owns completion. */
export function isFilterSessionActive(): boolean {
  return filterSession !== null;
}

function destroyActiveMenu(): void {
  if (activeMenu) {
    const menu = activeMenu;
    activeMenu = null;
    menu.destroy();
  }
}

export function closeFrontmatterMenu(): void {
  destroyActiveMenu();
  filterSession = null;
}

/** Close menu state owned by a destroyed editor view (popout/tab close). */
export function closeFrontmatterMenuFor(view: EditorView): void {
  if (activeMenu?.view === view) destroyActiveMenu();
  if (filterSession?.view === view) filterSession = null;
}

function placeMenu(dom: HTMLElement, view: EditorView, pos: number): void {
  const coords = view.coordsAtPos(pos);
  if (!coords) return;

  const win = view.dom.ownerDocument.defaultView ?? window;
  const margin = 8;
  dom.setCssProps({
    left: `${Math.max(margin, Math.min(coords.left, win.innerWidth - 220))}px`,
    top: `${coords.bottom + 4}px`,
  });

  const rect = dom.getBoundingClientRect();
  if (rect.bottom > win.innerHeight - margin) {
    dom.setCssProps({ top: `${Math.max(margin, coords.top - rect.height - 4)}px` });
  }
  if (rect.right > win.innerWidth - margin) {
    dom.setCssProps({ left: `${Math.max(margin, win.innerWidth - rect.width - margin)}px` });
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

  if (options.filterable) {
    filterSession = {
      view,
      anchor:
        options.filterAnchor ??
        options.replaceRange?.from ??
        pos - (options.replaceBefore ?? 0),
      items: options.filterItems ?? items,
      tabApplies: options.tabApplies,
    };
  }

  const doc = view.dom.ownerDocument;
  const win = doc.defaultView ?? window;
  const idPrefix = `mermaid-scribe-fm-${++optionIdCounter}`;
  const dom = doc.body.createDiv({
    cls: "mermaid-scribe-fm-menu",
    attr: { role: "listbox", id: `${idPrefix}-list` },
  });

  let activeIndex = 0;

  const apply = (item: FrontmatterMenuItem) => {
    closeFrontmatterMenu();
    insertGuardUntil = Date.now() + 150;
    const from =
      options.replaceRange?.from ??
      Math.max(0, pos - (options.replaceBefore ?? 0));
    const to = options.replaceRange?.to ?? pos;

    if (item.run) {
      if (from < to) {
        view.dispatch({
          changes: { from, to, insert: "" },
          selection: { anchor: from },
        });
      }
      item.run(view, from);
      return;
    }
    if (item.snippet) {
      if (from < to) {
        view.dispatch({
          changes: { from, to, insert: "" },
          selection: { anchor: from },
        });
      }
      applySnippetInView(view, from, item.snippet);
      return;
    }
    const anchor = from + item.insert.length;
    view.dispatch({
      changes: { from, to, insert: item.insert },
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
    buttons.forEach((button, i) => {
      button.toggleClass("is-active", i === activeIndex);
      button.setAttribute("aria-selected", String(i === activeIndex));
    });
    const activeButton = buttons[activeIndex];
    if (activeButton) {
      dom.setAttribute("aria-activedescendant", activeButton.id);
    }
  };

  items.forEach((item, index) => {
    const button = dom.createEl("button", {
      cls: "mermaid-scribe-fm-item",
      attr: {
        type: "button",
        role: "option",
        id: `${idPrefix}-${index}`,
        "aria-selected": "false",
      },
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
      // Keep the filter session so the typing filter can reopen the menu
      // with the typed prefix once the character lands in the document.
      destroyActiveMenu();
    }
  };
  const onScroll = () => closeFrontmatterMenu();
  const onResize = () => closeFrontmatterMenu();

  doc.addEventListener("mousedown", onMouseDown, true);
  win.addEventListener("keydown", onKeyDown, true);
  view.scrollDOM.addEventListener("scroll", onScroll, true);
  win.addEventListener("resize", onResize);

  activeMenu = {
    view,
    destroy() {
      doc.removeEventListener("mousedown", onMouseDown, true);
      win.removeEventListener("keydown", onKeyDown, true);
      view.scrollDOM.removeEventListener("scroll", onScroll, true);
      win.removeEventListener("resize", onResize);
      dom.remove();
    },
  };

  placeMenu(dom, view, pos);
  return true;
}

export function rankMenuItems(
  items: FrontmatterMenuItem[],
  query: string,
): FrontmatterMenuItem[] {
  const byCandidate = new Map<CompletionCandidate, FrontmatterMenuItem>();
  const candidates = items.map((item, index) => {
    const candidate: CompletionCandidate = {
      label: item.label,
      insert: item.insert,
      name: item.name,
      kind: "keyword",
      priority: item.priority ?? 50,
      order: item.order ?? index,
      matchText: item.matchText,
    };
    byCandidate.set(candidate, item);
    return candidate;
  });
  return rankCompletionCandidates(candidates, query, items.length).map(
    (candidate) => byCandidate.get(candidate)!,
  );
}

function reopenFilteredMenu(view: EditorView): void {
  const session = filterSession;
  if (!session || session.view !== view) return;

  const state = view.state;
  const selection = state.selection.main;
  if (!selection.empty) return;
  const pos = selection.from;
  const anchor = session.anchor;
  if (pos < anchor) {
    filterSession = null;
    return;
  }
  if (
    state.doc.lineAt(Math.min(anchor, state.doc.length)).number !==
    state.doc.lineAt(pos).number
  ) {
    filterSession = null;
    return;
  }

  const typed = state.doc.sliceString(anchor, pos);
  if (typed !== "" && /[\s,;{}[\]]/.test(typed)) {
    filterSession = null;
    return;
  }
  const items =
    typed === ""
      ? session.items
      : rankMenuItems(session.items, typed);
  if (items.length === 0) return;

  openFrontmatterMenu(view, pos, items, {
    tabApplies: session.tabApplies,
    filterable: true,
    replaceBefore: typed.length,
    filterAnchor: anchor,
    filterItems: session.items,
  });
}

/**
 * Typing filter for code-area floating menus (keyword list, `note`/`style`
 * chained menus). Config-block menus are handled by the frontmatter typing
 * plugin instead, so this only acts when a filterable session is active.
 */
export function floatingMenuTypingFilter(): Extension {
  return ViewPlugin.fromClass(
    class {
      private wasComposing = false;
      private scheduled = false;

      constructor(private readonly view: EditorView) {}

      destroy(): void {
        closeFrontmatterMenuFor(this.view);
      }

      update(update: ViewUpdate) {
        const composing = update.view.composing;
        const compositionEnded = this.wasComposing && !composing;
        this.wasComposing = composing;
        if (composing) return;
        if (
          !update.docChanged &&
          update.selectionSet &&
          filterSession &&
          filterSession.view === update.view
        ) {
          // Caret moved away from the menu context: drop the session so other
          // completion sources (EditorSuggest / native popup) resume.
          closeFrontmatterMenu();
          return;
        }
        if (!update.docChanged && !compositionEnded) return;
        if (!filterSession || filterSession.view !== update.view) return;
        if (this.scheduled) return;

        this.scheduled = true;
        const view = update.view;
        // `openFrontmatterMenu` measures coordinates through
        // `view.coordsAtPos()`, which is illegal during an editor update.
        queueMicrotask(() => {
          this.scheduled = false;
          if (!view.dom.isConnected) return;
          reopenFilteredMenu(view);
        });
      }
    },
  );
}
