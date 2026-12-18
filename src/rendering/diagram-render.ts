import { Component, MarkdownRenderer, loadMermaid } from "obsidian";
import { extractFrontmatterConfig } from "../analysis/frontmatter";
import type MermaidScribePlugin from "../main";

interface MermaidGlobalLike {
  initialize?: (config: Record<string, unknown>) => void;
  render?: (id: string, text: string) => unknown;
  mermaidAPI?: { getConfig?: () => Record<string, unknown> };
}

function markdownFence(code: string): string {
  return ["```mermaid", code, "```"].join("\n");
}

async function renderWithMarkdown(
  plugin: MermaidScribePlugin,
  container: HTMLElement,
  code: string,
  sourcePath: string,
  component: Component,
): Promise<void> {
  await MarkdownRenderer.render(
    plugin.app,
    markdownFence(code),
    container,
    sourcePath,
    component,
  );
}

/**
 * Renders the diagram straight through Obsidian's own mermaid instance.
 * This bypasses Obsidian's interactive-diagram wrapper (the native pan/zoom
 * controls), which would otherwise duplicate the view's own zoom UI and
 * double-apply zoom transforms.
 *
 * Returns false when the global mermaid instance is unavailable; throws on
 * actual render errors so the caller can surface them.
 */
async function renderRawMermaid(
  container: HTMLElement,
  code: string,
  config?: Record<string, unknown>,
): Promise<boolean> {
  const globalScope = window as unknown as { mermaid?: MermaidGlobalLike };
  if (typeof globalScope.mermaid?.render !== "function") {
    // Make sure Obsidian's bundled Mermaid is loaded so we never fall back to
    // MarkdownRenderer (whose pele.mount injects native zoom controls).
    try {
      await loadMermaid();
    } catch {
      // Fall through to the availability check below.
    }
  }
  const mermaid = globalScope.mermaid;
  if (typeof mermaid?.render !== "function") return false;

  const previous = mermaid.mermaidAPI?.getConfig?.();
  const id = `mermaid-scribe-render-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  try {
    if (config && previous && typeof mermaid.initialize === "function") {
      mermaid.initialize({ ...previous, ...config, startOnLoad: false });
    }

    const result = (await Promise.resolve(mermaid.render(id, code))) as
      | string
      | { svg?: string; bindFunctions?: (element: Element) => void }
      | undefined;
    const svg = typeof result === "string" ? result : result?.svg;
    if (!svg) throw new Error("mermaid.render returned no SVG.");

    const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
    const root = parsed.documentElement;
    if (!root || root.nodeName.toLowerCase() === "parsererror") {
      throw new Error("Could not parse the rendered SVG.");
    }
    container.empty();
    container.appendChild(root);
    if (
      result &&
      typeof result === "object" &&
      typeof result.bindFunctions === "function"
    ) {
      result.bindFunctions(container);
    }
    return true;
  } finally {
    if (previous && typeof mermaid.initialize === "function") {
      mermaid.initialize(previous);
    }
  }
}

export interface RenderMermaidOptions {
  /** Overrides the plugin "Diagram theme source" setting for this render. */
  themeSource?: "obsidian" | "frontmatter";
}

/**
 * Renders mermaid code honoring the "Diagram theme source" setting.
 * - obsidian: the app's own mermaid instance (theme follows the app).
 * - frontmatter: temporarily merges the diagram's frontmatter `config` into
 *   mermaid's configuration so its theme takes effect. The previous config is
 *   restored right after rendering; concurrent renders elsewhere may briefly
 *   pick up the temporary theme (hence "experimental").
 *
 * Falls back to `MarkdownRenderer` when the global mermaid instance is
 * unavailable.
 */
export async function renderMermaidInto(
  plugin: MermaidScribePlugin,
  container: HTMLElement,
  code: string,
  sourcePath: string,
  component: Component,
  options: RenderMermaidOptions = {},
): Promise<void> {
  let config: Record<string, unknown> | undefined;
  const themeSource = options.themeSource ?? plugin.settings.diagramThemeSource;
  if (themeSource === "frontmatter") {
    const extracted = extractFrontmatterConfig(code);
    if (extracted.hasBlock && extracted.config) {
      config = extracted.config;
    }
  }

  const rendered = await renderRawMermaid(container, code, config);
  if (rendered) return;

  await renderWithMarkdown(plugin, container, code, sourcePath, component);
}
