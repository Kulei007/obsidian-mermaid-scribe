export interface NativeSaveOptions {
  title: string;
  defaultPath: string;
  filterName: string;
  extensions: string[];
}

export type NativeSaveResult =
  | { status: "saved"; path: string }
  | { status: "canceled" }
  | { status: "unavailable" };

interface ElectronLike {
  electron?: {
    remote?: {
      dialog?: {
        showSaveDialogSync?: (options: {
          title?: string;
          defaultPath?: string;
          filters?: Array<{ name: string; extensions: string[] }>;
        }) => string | undefined;
      };
    };
  };
  require?: (id: string) => unknown;
}

/**
 * "Save as" through the desktop app's native dialog (any folder on disk).
 * Obsidian's renderer exposes Electron's remote dialog on `window.electron`;
 * returns "unavailable" when that bridge is missing so callers can fall back
 * to saving into the vault.
 */
export function saveFileWithDialog(
  data: string | ArrayBuffer,
  options: NativeSaveOptions,
): NativeSaveResult {
  const host = window as unknown as ElectronLike;
  const dialog = host.electron?.remote?.dialog;
  if (!dialog?.showSaveDialogSync) return { status: "unavailable" };

  try {
    const filePath = dialog.showSaveDialogSync({
      title: options.title,
      defaultPath: options.defaultPath,
      filters: [
        { name: options.filterName, extensions: options.extensions },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (!filePath) return { status: "canceled" };

    const fs = host.require?.("fs") as
      | { writeFileSync?: (path: string, contents: string | Uint8Array) => void }
      | undefined;
    if (!fs?.writeFileSync) return { status: "unavailable" };

    fs.writeFileSync(
      filePath,
      typeof data === "string" ? data : new Uint8Array(data),
    );
    return { status: "saved", path: filePath };
  } catch {
    return { status: "unavailable" };
  }
}
