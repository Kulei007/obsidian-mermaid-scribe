import type MermaidScribePlugin from "../main";
import { mountFullscreenButton } from "./fullscreen";
import { openFullscreenExport } from "./fullscreen-export";

interface TrackedDiagram {
  host: HTMLElement;
  button: HTMLButtonElement;
}

interface DocumentWatch {
  doc: Document;
  observer: MutationObserver;
  scheduled: boolean;
  entries: Map<HTMLElement, TrackedDiagram>;
}

const OWNED_CONTAINERS =
  ".mermaid-scribe-view, .mermaid-scribe-md-block-panel, .mermaid-scribe-split";

function isTrackableMermaid(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if (el.closest(OWNED_CONTAINERS)) return false;
  return el.querySelector("svg") !== null;
}

function mutationTouchesMermaid(record: MutationRecord): boolean {
  const target = record.target;
  const targetEl =
    target.nodeType === Node.ELEMENT_NODE
      ? (target as Element)
      : target.parentElement;
  if (targetEl?.closest(".mermaid")) return true;
  if (record.type !== "childList") return false;
  const touches = (node: Node): boolean => {
    if (node.nodeType !== Node.ELEMENT_NODE) return false;
    const el = node as Element;
    if (el.matches(".mermaid, .mermaid-scribe-fullscreen-btn")) return true;
    return el.querySelector(".mermaid") !== null;
  };
  for (const node of Array.from(record.addedNodes)) {
    if (touches(node)) return true;
  }
  for (const node of Array.from(record.removedNodes)) {
    if (touches(node)) return true;
  }
  return false;
}

function syncDocument(
  watch: DocumentWatch,
  download: (svg: SVGSVGElement) => void,
): void {
  const { doc, entries } = watch;
  for (const [el, entry] of Array.from(entries)) {
    if (
      !el.isConnected ||
      el.parentElement !== entry.host ||
      !entry.host.isConnected ||
      el.querySelector("svg") === null
    ) {
      entry.button.remove();
      if (
        entry.host.isConnected &&
        entry.host.querySelector(":scope > .mermaid-scribe-fullscreen-btn") ===
          null
      ) {
        entry.host.classList.remove("mermaid-scribe-fs-host");
      }
      entries.delete(el);
    }
  }

  const diagrams = Array.from(doc.querySelectorAll<HTMLElement>(".mermaid"));
  for (const el of diagrams) {
    if (entries.has(el) || !isTrackableMermaid(el)) continue;
    const host = el.parentElement;
    if (!host) continue;
    const button = mountFullscreenButton(
      host,
      () => el.querySelector("svg"),
      "Mermaid",
      download,
    );
    entries.set(el, { host, button });
  }
}

/**
 * Obsidian renders ```mermaid fences in Markdown notes natively into
 * `.mermaid` blocks (asynchronously and recycled by Live Preview). Watch the
 * workspace documents and keep a hover fullscreen button on every rendered
 * block that currently has an SVG.
 */
export function registerRenderedMermaidFullscreen(
  plugin: MermaidScribePlugin,
): void {
  const watches = new Map<Document, DocumentWatch>();
  const download = (svg: SVGSVGElement): void => {
    openFullscreenExport(
      plugin.app,
      svg,
      plugin.app.workspace.getActiveFile(),
      "diagram",
    );
  };

  const watchDocument = (doc: Document | null | undefined): void => {
    if (!doc?.body || watches.has(doc)) return;
    const watch: DocumentWatch = {
      doc,
      observer: new MutationObserver((records) => {
        if (watch.scheduled) return;
        if (!records.some(mutationTouchesMermaid)) return;
        watch.scheduled = true;
        queueMicrotask(() => {
          watch.scheduled = false;
          if (watches.get(doc) === watch) syncDocument(watch, download);
        });
      }),
      scheduled: false,
      entries: new Map(),
    };
    watches.set(doc, watch);
    watch.observer.observe(doc.body, { childList: true, subtree: true });
    syncDocument(watch, download);
  };

  const docs = new Set<Document>();
  docs.add(activeDocument);
  plugin.app.workspace.iterateAllLeaves((leaf) => {
    const doc = leaf.view?.containerEl?.ownerDocument;
    if (doc) docs.add(doc);
  });
  docs.forEach(watchDocument);

  plugin.registerEvent(
    plugin.app.workspace.on("window-open", (_workspaceWindow, window) => {
      watchDocument(window.document);
    }),
  );

  plugin.register(() => {
    for (const watch of watches.values()) {
      watch.observer.disconnect();
      for (const entry of watch.entries.values()) {
        entry.button.remove();
        entry.host.classList.remove("mermaid-scribe-fs-host");
      }
      watch.entries.clear();
    }
    watches.clear();
  });
}
