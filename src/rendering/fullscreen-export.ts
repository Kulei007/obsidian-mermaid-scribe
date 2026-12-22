import { App, TFile } from "obsidian";
import { ExportModal } from "../modals/export-modal";
import { defaultPathBesideFile, exportDiagram } from "../utils/diagram-export";

/**
 * Serializes a rendered diagram SVG at its base size for export (standalone
 * SVG viewers cannot honor the view's max-width/max-height caps).
 */
export function serializeSvgForExport(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGElement;
  const viewBox = (svg.getAttribute("viewBox") ?? "")
    .split(/[\s,]+/)
    .map(Number);
  let width = parseFloat(svg.getAttribute("width") ?? "");
  let height = parseFloat(svg.getAttribute("height") ?? "");
  if (
    (!Number.isFinite(width) || !Number.isFinite(height)) &&
    viewBox.length === 4 &&
    viewBox.every(Number.isFinite)
  ) {
    width = viewBox[2];
    height = viewBox[3];
  }
  if (!Number.isFinite(width) || width <= 0) {
    width = svg.clientWidth || 800;
  }
  if (!Number.isFinite(height) || height <= 0) {
    height = svg.clientHeight || 600;
  }
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("xmlns:xlink", "http://www.w3.org/1999/xlink");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  clone.style.removeProperty("max-width");
  clone.style.removeProperty("max-height");
  clone.style.width = `${width}px`;
  clone.style.height = `${height}px`;
  return new XMLSerializer().serializeToString(clone);
}

/**
 * Opens the export dialog for a diagram shown in fullscreen. Uses the
 * source file's name and folder when known, matching the other download
 * buttons of the plugin.
 */
export function openFullscreenExport(
  app: App,
  svg: SVGSVGElement,
  file: TFile | null,
  fallbackName = "diagram",
): void {
  const markup = serializeSvgForExport(svg);
  const baseName = file?.basename ?? fallbackName;
  const filePath = file?.path ?? null;
  const folder = file?.parent?.path ?? "";
  new ExportModal(app, markup, baseName, (options) => {
    void exportDiagram({
      app,
      svg: markup,
      options,
      defaultPath: (kind) =>
        defaultPathBesideFile(app, filePath, baseName, kind),
      folder,
      baseName,
    });
  }).open();
}
