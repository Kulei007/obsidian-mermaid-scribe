import { t } from "../i18n";
import { withOpaqueBackground, svgToPng } from "./diagram-export";
import type { CopyFormat } from "./copy-format";

function canWriteClipboard(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.clipboard?.write === "function" &&
    typeof ClipboardItem !== "undefined"
  );
}

async function writeSvgToClipboard(svg: string): Promise<void> {
  if (canWriteClipboard()) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "image/svg+xml": new Blob([svg], { type: "image/svg+xml" }),
          "text/plain": new Blob([svg], { type: "text/plain" }),
        }),
      ]);
      return;
    } catch {
      // Some platforms do not accept SVG in the async clipboard; try text
      // below so the copied markup can still be pasted as source.
    }
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([svg], { type: "text/plain" }),
        }),
      ]);
      return;
    } catch {
      // Fall through to writeText.
    }
  }
  if (typeof navigator.clipboard?.writeText === "function") {
    await navigator.clipboard.writeText(svg);
    return;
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
    new ClipboardItem({
      "image/png": new Blob([new Uint8Array(png)], { type: "image/png" }),
    }),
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
