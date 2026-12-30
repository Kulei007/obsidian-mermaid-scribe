export type CopyFormat = "png" | "svg";

export const DEFAULT_COPY_FORMAT: CopyFormat = "png";

type CopyFormatListener = (format: CopyFormat) => void;

let currentCopyFormat: CopyFormat = DEFAULT_COPY_FORMAT;
const listeners = new Set<CopyFormatListener>();

export function normalizeCopyFormat(value: unknown): CopyFormat {
  return value === "svg" ? "svg" : "png";
}

export function getLastCopyFormat(): CopyFormat {
  return currentCopyFormat;
}

/** Restores the saved preference without notifying persistence listeners. */
export function hydrateCopyFormat(value: unknown): void {
  currentCopyFormat = normalizeCopyFormat(value);
}

export function setLastCopyFormat(format: CopyFormat): void {
  const next = normalizeCopyFormat(format);
  if (next === currentCopyFormat) return;
  currentCopyFormat = next;
  for (const listener of listeners) listener(next);
}

export function subscribeCopyFormat(listener: CopyFormatListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
