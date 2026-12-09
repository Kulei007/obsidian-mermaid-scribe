import { Component, MarkdownRenderer } from "obsidian";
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
 * Renders mermaid code honoring the "Diagram theme source" setting.
 * - obsidian: MarkdownRenderer (theme follows the app, like regular notes).
 * - frontmatter: temporarily merges the diagram's frontmatter `config` into
 *   mermaid's configuration so its theme takes effect. The previous config is
 *   restored right after rendering; concurrent renders elsewhere may briefly
 *   pick up the temporary theme (hence "experimental").
 */
export async function renderMermaidInto(
  plugin: MermaidScribePlugin,
  container: HTMLElement,
  code: string,
  sourcePath: string,
  component: Component,
): Promise<void> {
  if (plugin.settings.diagramThemeSource !== "frontmatter") {
    await renderWithMarkdown(plugin, container, code, sourcePath, component);
    return;
  }

  const { hasBlock, config } = extractFrontmatterConfig(code);
  if (!hasBlock || !config) {
    await renderWithMarkdown(plugin, container, code, sourcePath, component);
    return;
  }

  const mermaid = (window as unknown as { mermaid?: MermaidGlobalLike }).mermaid;
  if (typeof mermaid?.render !== "function") {
    await renderWithMarkdown(plugin, container, code, sourcePath, component);
    return;
  }

  const previous = mermaid.mermaidAPI?.getConfig?.();
  const id = `mermaid-scribe-render-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  try {
    if (previous && typeof mermaid.initialize === "function") {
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
  } catch (error) {
    container.empty();
    container.createDiv({
      cls: "mermaid-scribe-error",
      text: `Mermaid render error: ${String(error)}`,
    });
  } finally {
    if (previous && typeof mermaid.initialize === "function") {
      mermaid.initialize(previous);
    }
  }
}
