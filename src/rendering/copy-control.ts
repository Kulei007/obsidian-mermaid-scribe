import { Notice } from "obsidian";
import { t } from "../i18n";
import { copyDiagramToClipboard } from "../utils/copy-diagram";
import {
  getLastCopyFormat,
  setLastCopyFormat,
  subscribeCopyFormat,
  type CopyFormat,
} from "../utils/copy-format";

export type CopyControlVariant = "preview" | "fullscreen";

export interface CopyControlOptions {
  parent: HTMLElement;
  variant?: CopyControlVariant;
  /** Keep focus on the trigger (and editor) while the format menu is open. */
  preserveTriggerFocus?: boolean;
  getSvg: () => string | null;
}

export interface CopyControlHandle {
  el: HTMLElement;
  destroy(): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const FORMATS: readonly CopyFormat[] = ["png", "svg"];
const ICON_PATHS = {
  copy: [
    "M20 8h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2Z",
    "M5 16H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  ],
  chevron: ["m6 9 6 6 6-6"],
  check: ["M20 6 9 17l-5-5"],
  loader: ["M21 12a9 9 0 1 1-6.219-8.56"],
} as const;

function appendIcon(
  parent: HTMLElement,
  paths: readonly string[],
  size: number,
): void {
  const svg = parent.ownerDocument.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = parent.ownerDocument.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  parent.appendChild(svg);
}

function formatName(format: CopyFormat): string {
  return format === "png" ? t("copy.png") : t("copy.svg");
}

function buttonLabel(format: CopyFormat): string {
  return format === "png" ? t("copy.buttonPng") : t("copy.buttonSvg");
}

function formatDescription(format: CopyFormat): string {
  return format === "png" ? t("copy.pngDetail") : t("copy.svgDetail");
}

function copiedMessage(format: CopyFormat): string {
  return format === "png" ? t("copy.copiedPng") : t("copy.copiedSvg");
}

export function createCopyControl(
  options: CopyControlOptions,
): CopyControlHandle {
  const doc = options.parent.ownerDocument;
  const win = doc.defaultView ?? window;
  const variant = options.variant ?? "preview";
  const preserveTriggerFocus = options.preserveTriggerFocus === true;

  const root = doc.createElement("div");
  root.className = "mermaid-scribe-copy-control";
  if (variant === "fullscreen") root.classList.add("is-fullscreen");
  root.dataset.state = "idle";
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", t("copy.button"));

  const mainBtn = doc.createElement("button");
  mainBtn.type = "button";
  mainBtn.className = "mermaid-scribe-copy-main";
  const iconEl = doc.createElement("span");
  iconEl.className = "mermaid-scribe-copy-icon";
  iconEl.setAttribute("aria-hidden", "true");
  mainBtn.appendChild(iconEl);

  const toggleBtn = doc.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "mermaid-scribe-copy-toggle";
  toggleBtn.setAttribute("aria-label", t("copy.menuLabel"));
  toggleBtn.setAttribute("title", t("copy.menuLabel"));
  toggleBtn.setAttribute("aria-haspopup", "menu");
  toggleBtn.setAttribute("aria-expanded", "false");
  appendIcon(toggleBtn, ICON_PATHS.chevron, 12);

  root.append(mainBtn, toggleBtn);
  options.parent.appendChild(root);

  const menu = doc.createElement("div");
  menu.className = "mermaid-scribe-copy-menu";
  menu.hidden = true;
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", t("copy.menuTitle"));
  const menuId = `mermaid-scribe-copy-menu-${Math.random().toString(36).slice(2, 9)}`;
  menu.id = menuId;
  toggleBtn.setAttribute("aria-controls", menuId);

  const menuTitle = doc.createElement("div");
  menuTitle.className = "mermaid-scribe-copy-menu-title";
  menuTitle.textContent = t("copy.menuTitle");
  menu.appendChild(menuTitle);

  const items = FORMATS.map((format) => {
    const item = doc.createElement("button");
    item.type = "button";
    item.className = "mermaid-scribe-copy-item";
    item.dataset.format = format;
    item.id = `${menuId}-${format}`;
    item.setAttribute("role", "menuitemradio");
    item.setAttribute("aria-checked", "false");
    item.tabIndex = -1;
    const text = doc.createElement("span");
    text.className = "mermaid-scribe-copy-item-text";
    const title = doc.createElement("span");
    title.className = "mermaid-scribe-copy-item-title";
    title.textContent = formatName(format);
    const desc = doc.createElement("span");
    desc.className = "mermaid-scribe-copy-item-desc";
    desc.textContent = formatDescription(format);
    text.append(title, desc);
    const check = doc.createElement("span");
    check.className = "mermaid-scribe-copy-item-check";
    check.setAttribute("aria-hidden", "true");
    appendIcon(check, ICON_PATHS.check, 14);
    item.append(text, check);
    menu.appendChild(item);
    return item;
  });
  doc.body.appendChild(menu);

  let menuOpen = false;
  let activeIndex = 0;
  let busy = false;
  let destroyed = false;
  let feedbackTimer: number | null = null;

  function syncFormatUi(): void {
    const format = getLastCopyFormat();
    const label = buttonLabel(format);
    mainBtn.setAttribute("aria-label", label);
    mainBtn.setAttribute("title", label);
    for (const item of items) {
      item.setAttribute(
        "aria-checked",
        item.dataset.format === format ? "true" : "false",
      );
    }
  }

  function setIconState(state: "idle" | "copying" | "success"): void {
    root.dataset.state = state;
    iconEl.replaceChildren();
    appendIcon(
      iconEl,
      state === "copying"
        ? ICON_PATHS.loader
        : state === "success"
          ? ICON_PATHS.check
          : ICON_PATHS.copy,
      14,
    );
    mainBtn.setAttribute("aria-busy", state === "copying" ? "true" : "false");
    if (state === "copying") {
      mainBtn.setAttribute("aria-label", t("copy.copying"));
      mainBtn.setAttribute("title", t("copy.copying"));
    } else {
      syncFormatUi();
    }
  }

  function setActiveIndex(index: number, focus: boolean): void {
    const count = items.length;
    if (count === 0) return;
    activeIndex = ((index % count) + count) % count;
    items.forEach((item, i) => {
      item.classList.toggle("is-active", i === activeIndex);
      item.tabIndex = i === activeIndex ? 0 : -1;
    });
    if (menuOpen) {
      toggleBtn.setAttribute(
        "aria-activedescendant",
        items[activeIndex]?.id ?? "",
      );
    }
    if (focus) items[activeIndex]?.focus({ preventScroll: true });
  }

  function positionMenu(): void {
    const rect = toggleBtn.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    const width = menuRect.width || 252;
    const height = menuRect.height || 122;
    const left = Math.min(
      Math.max(margin, rect.right - width),
      Math.max(margin, win.innerWidth - width - margin),
    );
    let top = rect.bottom + gap;
    if (top + height > win.innerHeight - margin) {
      top = Math.max(margin, rect.top - gap - height);
    }
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function onDocMouseDown(event: MouseEvent): void {
    if (!menuOpen) return;
    const target = event.target as Node | null;
    if (target && (menu.contains(target) || root.contains(target))) return;
    closeMenu();
  }

  function onDocKeyDown(event: KeyboardEvent): void {
    if (!menuOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    const target = event.target as Node | null;
    if (!target || (!menu.contains(target) && !root.contains(target))) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(activeIndex + 1, !preserveTriggerFocus);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(activeIndex - 1, !preserveTriggerFocus);
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(0, !preserveTriggerFocus);
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(items.length - 1, !preserveTriggerFocus);
    } else if (event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    } else if (
      preserveTriggerFocus &&
      target &&
      toggleBtn.contains(target) &&
      (event.key === "Enter" || event.key === " ")
    ) {
      event.preventDefault();
      event.stopPropagation();
      chooseFormat(FORMATS[activeIndex] ?? getLastCopyFormat());
    }
  }

  function onViewportChange(): void {
    closeMenu();
  }

  function openMenu(): void {
    if (menuOpen || busy || destroyed) return;
    menuOpen = true;
    menu.hidden = false;
    toggleBtn.setAttribute("aria-expanded", "true");
    syncFormatUi();
    positionMenu();
    setActiveIndex(
      FORMATS.indexOf(getLastCopyFormat()),
      !preserveTriggerFocus,
    );
    doc.addEventListener("mousedown", onDocMouseDown, true);
    doc.addEventListener("keydown", onDocKeyDown, true);
    win.addEventListener("resize", onViewportChange);
    win.addEventListener("scroll", onViewportChange, true);
  }

  function closeMenu(restoreFocus = false): void {
    if (!menuOpen) return;
    menuOpen = false;
    menu.hidden = true;
    toggleBtn.setAttribute("aria-expanded", "false");
    toggleBtn.removeAttribute("aria-activedescendant");
    doc.removeEventListener("mousedown", onDocMouseDown, true);
    doc.removeEventListener("keydown", onDocKeyDown, true);
    win.removeEventListener("resize", onViewportChange);
    win.removeEventListener("scroll", onViewportChange, true);
    const active = doc.activeElement;
    if (
      !destroyed &&
      !preserveTriggerFocus &&
      (restoreFocus || (active && menu.contains(active)))
    ) {
      toggleBtn.focus({ preventScroll: true });
    }
  }

  async function runCopy(format: CopyFormat): Promise<void> {
    if (busy || destroyed) return;
    const svg = options.getSvg();
    if (!svg || !svg.trim()) {
      new Notice(t("export.empty"), 2200);
      return;
    }
    closeMenu();
    busy = true;
    if (feedbackTimer !== null) {
      win.clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
    mainBtn.disabled = true;
    toggleBtn.disabled = true;
    setIconState("copying");
    try {
      await copyDiagramToClipboard(svg, format);
      if (destroyed) return;
      setIconState("success");
      new Notice(copiedMessage(format), 2200);
      feedbackTimer = win.setTimeout(() => {
        feedbackTimer = null;
        if (destroyed) return;
        busy = false;
        mainBtn.disabled = false;
        toggleBtn.disabled = false;
        setIconState("idle");
      }, 1500);
    } catch (error) {
      if (destroyed) return;
      busy = false;
      mainBtn.disabled = false;
      toggleBtn.disabled = false;
      setIconState("idle");
      const message = error instanceof Error ? error.message : String(error);
      new Notice(t("copy.failed", { message }), 5000);
    }
  }

  function chooseFormat(format: CopyFormat): void {
    closeMenu();
    setLastCopyFormat(format);
    syncFormatUi();
    void runCopy(format);
  }

  mainBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void runCopy(getLastCopyFormat());
  });
  toggleBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (menuOpen) closeMenu();
    else openMenu();
  });
  for (const item of items) {
    item.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const format = item.dataset.format === "svg" ? "svg" : "png";
      chooseFormat(format);
    });
    item.addEventListener("mouseenter", () => {
      const index = items.indexOf(item);
      if (index >= 0) setActiveIndex(index, false);
    });
  }
  if (preserveTriggerFocus) {
    menu.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  }

  const unsubscribe = subscribeCopyFormat(() => {
    syncFormatUi();
  });
  syncFormatUi();
  setIconState("idle");

  return {
    el: root,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      closeMenu();
      if (feedbackTimer !== null) {
        win.clearTimeout(feedbackTimer);
        feedbackTimer = null;
      }
      unsubscribe();
      menu.remove();
      root.remove();
    },
  };
}
