import { App, Notice, normalizePath } from "obsidian";
import { ExportOptions } from "../modals/export-modal";
import { t } from "../i18n";
import { saveFileWithDialog } from "./save-file";

/** Adds a white backdrop rect so SVG exports are not transparent. */
export function withOpaqueBackground(svgMarkup: string): string {
  const parsed = new DOMParser().parseFromString(svgMarkup, "image/svg+xml");
  const root = parsed.documentElement as unknown as SVGSVGElement;
  if (!root || root.nodeName.toLowerCase() === "parsererror") {
    return svgMarkup;
  }
  const viewBox = (root.getAttribute("viewBox") ?? "")
    .split(/[\s,]+/)
    .map(Number);
  const width =
    viewBox.length === 4 && Number.isFinite(viewBox[2])
      ? viewBox[2]
      : parseFloat(root.getAttribute("width") ?? "") || 800;
  const height =
    viewBox.length === 4 && Number.isFinite(viewBox[3])
      ? viewBox[3]
      : parseFloat(root.getAttribute("height") ?? "") || 600;
  const rect = createSvg("rect", {
    attr: {
      x: "0",
      y: "0",
      width: String(width),
      height: String(height),
      fill: "#ffffff",
    },
  });
  root.insertBefore(rect, root.firstChild);
  return new XMLSerializer().serializeToString(root);
}

export async function svgToPng(
  svg: string,
  scale: number,
  transparent = false,
): Promise<ArrayBuffer> {
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  const svgEl = parsed.documentElement as unknown as SVGSVGElement;

  let width = parseFloat(svgEl.getAttribute("width") ?? "");
  let height = parseFloat(svgEl.getAttribute("height") ?? "");
  const viewBox = (svgEl.getAttribute("viewBox") ?? "")
    .split(/[\s,]+/)
    .map(Number);

  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    if (viewBox.length === 4 && viewBox.every(Number.isFinite)) {
      width = viewBox[2];
      height = viewBox[3];
    }
  }
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    width = 800;
    height = 600;
  }

  svgEl.setAttribute("width", String(width));
  svgEl.setAttribute("height", String(height));

  const serialized = new XMLSerializer().serializeToString(svgEl);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;

  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(t("export.decodeFailed")));
    image.src = url;
  });

  const canvas = createEl("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));

  const context = canvas.getContext("2d");
  if (!context) throw new Error(t("export.canvasUnavailable"));

  if (!transparent) {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) throw new Error(t("export.pngEncodeFailed"));

  return blob.arrayBuffer();
}

export interface DiagramExportRequest {
  app: App;
  svg: string;
  options: ExportOptions;
  /** Default absolute path for the native "Save as" dialog. */
  defaultPath: (kind: "svg" | "png") => string;
  /** Vault folder used when the desktop dialog bridge is unavailable. */
  folder: string;
  /** Base file name (without suffix) used for the vault fallback. */
  baseName: string;
}

/**
 * Exports a rendered diagram according to the export dialog options: SVG or
 * PNG (scale / transparent background), preferring the native "Save as"
 * dialog and falling back to a unique file inside the vault.
 */
export async function exportDiagram(
  request: DiagramExportRequest,
): Promise<void> {
  const { app, options, defaultPath, folder, baseName } = request;
  try {
    const svg = options.transparent
      ? request.svg
      : withOpaqueBackground(request.svg);
    const data: string | ArrayBuffer =
      options.format === "svg"
        ? svg
        : await svgToPng(svg, options.scale, options.transparent);

    // Preferred: native "Save as" dialog (any folder, any file name).
    const saved = saveFileWithDialog(data, {
      title: t("export.saveTitle"),
      defaultPath: defaultPath(options.format),
      filterName:
        options.format === "svg"
          ? t("export.filterSvg")
          : t("export.filterPng"),
      extensions: [options.format],
    });
    if (saved.status === "canceled") return;
    if (saved.status === "saved") {
      new Notice(t("export.done", { path: saved.path }));
      return;
    }

    // Fallback (no desktop dialog bridge): save into the vault.
    const build = (suffix: string) =>
      normalizePath(
        folder && folder !== "/"
          ? `${folder}/${baseName}${suffix}.${options.format}`
          : `${baseName}${suffix}.${options.format}`,
      );
    let candidate = build("");
    let index = 1;
    while (app.vault.getAbstractFileByPath(candidate)) {
      candidate = build(` ${index}`);
      index++;
    }
    if (options.format === "svg") {
      await app.vault.create(candidate, svg);
    } else {
      await app.vault.createBinary(candidate, data as ArrayBuffer);
    }
    new Notice(t("export.done", { path: candidate }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    new Notice(t("export.failed", { message }));
  }
}

/** Computes the default "Save as" path next to a vault file. */
export function defaultPathBesideFile(
  app: App,
  filePath: string | null | undefined,
  baseName: string,
  kind: "svg" | "png",
): string {
  const name = `${baseName}.${kind}`;
  const adapter = app.vault.adapter as unknown as {
    getFullPath?: (path: string) => string;
  };
  try {
    if (filePath && typeof adapter.getFullPath === "function") {
      const full = adapter.getFullPath(filePath).replace(/\\/g, "/");
      const dir = full.slice(0, full.lastIndexOf("/") + 1);
      if (dir) return `${dir}${name}`;
    }
  } catch {
    // Ignore: fall back to a bare file name.
  }
  return name;
}
