import { t } from "../i18n";
import { withOpaqueBackground, svgToPng } from "./diagram-export";
import type { CopyFormat } from "./copy-format";
import { buildSvgClipboardHtml } from "./copy-clipboard-payload";

function canWriteClipboard(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem !== "undefined"
  );
}

function pngBlob(png: ArrayBuffer): Blob {
  return new Blob([new Uint8Array(png)], { type: "image/png" });
}

async function writeSvgToClipboard(svg: string): Promise<void> {
  if (!canWriteClipboard()) {
    throw new Error(t("copy.clipboardUnavailable"));
  }

  const svgBlob = new Blob([svg], { type: "image/svg+xml" });
  const htmlBlob = new Blob([buildSvgClipboardHtml(svg)], {
    type: "text/html",
  });
  // Keep SVG as an image: adding image/png makes Obsidian paste a PNG
  // attachment instead of an SVG one.
  const payloads: Array<Record<string, Blob>> = [
    { "image/svg+xml": svgBlob, "text/html": htmlBlob },
    { "image/svg+xml": svgBlob },
    { "text/html": htmlBlob },
  ];

  for (const types of payloads) {
    try {
      await navigator.clipboard.write([new ClipboardItem(types)]);
      return;
    } catch {
      // Try the next, more widely supported image representation.
    }
  }
  throw new Error(t("copy.clipboardUnavailable"));
}

async function writePngToClipboard(svg: string): Promise<void> {
  // Copy matches the default export look: 2× resolution on a white card.
  const png = await svgToPng(withOpaqueBackground(svg), 2, false);
  if (!canWriteClipboard()) {
    throw new Error(t("copy.clipboardUnavailable"));
  }
  await navigator.clipboard.write([
    new ClipboardItem({ "image/png": pngBlob(png) }),
  ]);
}

/** Copies a serialized Mermaid SVG to the system clipboard. */
export async function copyDiagramToClipboard(
  svg: string,
  format: CopyFormat,
): Promise<void> {
  const markup = svg.trim();
  if (!markup) throw new Error(t("export.empty"));
  if (format === "svg") {
    await writeSvgToClipboard(withOpaqueBackground(markup));
    return;
  }
  await writePngToClipboard(markup);
}
