import { Annotation, Extension, Prec } from "@codemirror/state";
import { EditorView, keymap, ViewPlugin, ViewUpdate } from "@codemirror/view";
import {
  findFrontmatterBlock,
  FrontmatterCompletion,
  getFrontmatterCompletion,
  keyOptionsFor,
  valueOptionsFor,
} from "../analysis/frontmatter";
import { frontmatterCompletionInFence } from "./fence-frontmatter";
import { getCachedMermaidFences, stripQuotePrefix } from "./mermaid-fence";
import { configKeyLabel, configValueLabel, t } from "../i18n";
import {
  isInsertGuardActive,
  FrontmatterMenuItem,
  openFrontmatterMenu,
} from "./frontmatter-menu";

export { closeFrontmatterMenu } from "./frontmatter-menu";

const normalizedIndentAnnotation = Annotation.define<boolean>();

function leadingTabChange(
  text: string,
): { start: number; end: number; insert: string } | null {
  const leading = /^[ \t]*/.exec(text)?.[0] ?? "";
  if (!leading.includes("\t")) return null;
  return { start: 0, end: leading.length, insert: leading.replace(/\t/g, "  ") };
}

/**
 * Mermaid's frontmatter YAML parser rejects tabs for indentation. Existing
 * blocks (or pasted text) may contain leading tabs, which makes Obsidian
 * show a "Front matter is not valid YAML" warning; normalize those leading
 * tabs to spaces inside mermaid frontmatter blocks.
 */
export function createFrontmatterIndentNormalizer(
  inMermaid: (view: EditorView, pos: number) => boolean,
  scopedToFence: boolean,
): Extension {
  return ViewPlugin.fromClass(
    class {
      private scheduled = false;

      constructor(private readonly view: EditorView) {
        this.schedule();
      }

      update(update: ViewUpdate) {
        if (update.docChanged) this.schedule();
      }

      private schedule(): void {
        if (this.scheduled) return;
        this.scheduled = true;
        queueMicrotask(() => {
          this.scheduled = false;
          if (!this.view.dom.isConnected) return;
          this.normalize();
        });
      }

      private normalize(): void {
        const view = this.view;
        const doc = view.state.doc;
        const changes: Array<{ from: number; to: number; insert: string }> = [];

        if (scopedToFence) {
          for (const fence of getCachedMermaidFences(doc)) {
            if (fence.contentStartLine > fence.contentEndLine) continue;
            const count = fence.contentEndLine - fence.contentStartLine + 1;
            const localLines: string[] = [];
            for (let i = 0; i < count; i++) {
              localLines.push(
                stripQuotePrefix(
                  doc.line(fence.contentStartLine + i + 1).text,
                  fence.quoteDepth,
                ).rest,
              );
            }
            const block = findFrontmatterBlock(
              (index) => localLines[index] ?? "",
              count - 1,
            );
            if (!block) continue;
            const end = block.end ?? count;
            for (let local = block.start + 1; local < end; local++) {
              const raw = doc.line(fence.contentStartLine + local + 1);
              if (!inMermaid(view, raw.from)) continue;
              const { prefix, rest } = stripQuotePrefix(
                raw.text,
                fence.quoteDepth,
              );
              const change = leadingTabChange(rest);
              if (!change) continue;
              const base = raw.from + prefix.length;
              changes.push({
                from: base + change.start,
                to: base + change.end,
                insert: change.insert,
              });
            }
          }
        } else {
          const block = findFrontmatterBlock(
            (index) => doc.line(index + 1).text,
            doc.lines - 1,
          );
          if (block) {
            const end = block.end ?? doc.lines;
            for (let lineIndex = block.start + 1; lineIndex < end; lineIndex++) {
              const line = doc.line(lineIndex + 1);
              if (!inMermaid(view, line.from)) continue;
              const change = leadingTabChange(line.text);
              if (!change) continue;
              changes.push({
                from: line.from + change.start,
                to: line.from + change.end,
                insert: change.insert,
              });
            }
          }
        }

        if (changes.length === 0) return;
        view.dispatch({
          changes,
          annotations: normalizedIndentAnnotation.of(true),
        });
      }
    },
  );
}

function frontmatterAt(
  view: EditorView,
  pos: number,
  scopedToFence: boolean,
): FrontmatterCompletion | null {
  if (scopedToFence) {
    return frontmatterCompletionInFence(view.state, pos);
  }

  const doc = view.state.doc;
  const line = doc.lineAt(pos);
  const block = findFrontmatterBlock(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
  );
  const lineIndex = line.number - 1;
  const inBlock =
    !!block &&
    lineIndex > block.start &&
    (block.end === null || lineIndex < block.end);
  if (!inBlock) return null;

  return getFrontmatterCompletion(
    (index) => doc.line(index + 1).text,
    doc.lines - 1,
    lineIndex,
    pos - line.from,
  );
}

/** Whether `pos` sits inside the mermaid `--- ... ---` config block. */
export function isInFrontmatterAt(
  view: EditorView,
  pos: number,
  scopedToFence: boolean,
): boolean {
  return frontmatterAt(view, pos, scopedToFence) !== null;
}

function valueItems(key: string): FrontmatterMenuItem[] {
  return valueOptionsFor(key).map((value) => ({
    label: value,
    insert: value,
    name: configValueLabel(value),
    detail: t("completion.frontmatterValue"),
  }));
}

function menuItems(frontmatter: FrontmatterCompletion): FrontmatterMenuItem[] {
  if (frontmatter.kind === "values") {
    return valueItems(frontmatter.key);
  }
  return keyOptionsFor(frontmatter.parentKey).map((key) => {
    const item: FrontmatterMenuItem = {
      label: `${key}:`,
      insert: `${key}:`,
      name: configKeyLabel(key),
      detail: t("completion.frontmatterKey"),
    };
    const values = valueItems(key);
    if (values.length > 0) {
      item.values = values;
    }
    return item;
  });
}

function openMenuAtCursor(view: EditorView, scopedToFence: boolean): void {
  const pos = view.state.selection.main.from;
  const frontmatter = frontmatterAt(view, pos, scopedToFence);
  if (!frontmatter) return;

  const items = menuItems(frontmatter);
  if (items.length > 0) {
    openFrontmatterMenu(view, pos, items);
  }
}

/**
 * Deterministic input handling for the `--- ... ---` block, identical in
 * Markdown notes (fence-scoped) and the `.mmd` view (document-level):
 * Tab indents then shows the new level's candidates; Enter shows the current
 * level's keys; Space on an empty line shows keys; `:` after theme/look/layout
 * shows value candidates.
 */
export function createFrontmatterInputSupport(
  inMermaid: (view: EditorView, pos: number) => boolean,
  scopedToFence: boolean,
): Extension {
  // Mermaid's YAML frontmatter parser rejects tabs for indentation, so the
  // config block always indents with spaces (even when the Markdown editor
  // is configured to indent with tabs).
  const indentWithSpaces = (view: EditorView): void => {
    const selection = view.state.selection.main;
    const line = view.state.doc.lineAt(selection.from);
    const spaces = "  ";
    view.dispatch({
      changes: { from: line.from, insert: spaces },
      selection: { anchor: selection.from + spaces.length },
      userEvent: "input.indent",
    });
  };

  const newlineKeepingSpaces = (view: EditorView): void => {
    const selection = view.state.selection.main;
    const line = view.state.doc.lineAt(selection.from);
    const before = line.text.slice(0, selection.from - line.from);
    const leading = /^[ \t]*/.exec(before)?.[0] ?? "";
    const indent = leading.replace(/\t/g, "  ");
    const insert = `\n${indent}`;
    view.dispatch({
      changes: { from: selection.from, to: selection.to, insert },
      selection: { anchor: selection.from + insert.length },
      scrollIntoView: true,
      userEvent: "input",
    });
  };

  const inBlock = (view: EditorView, pos: number): boolean =>
    inMermaid(view, pos) && frontmatterAt(view, pos, scopedToFence) !== null;

  return Prec.highest(
    keymap.of([
      {
        key: "Tab",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty || !inBlock(view, selection.from)) return false;

          indentWithSpaces(view);
          openMenuAtCursor(view, scopedToFence);
          return true;
        },
      },
      {
        key: "Enter",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty || !inBlock(view, selection.from)) return false;

          newlineKeepingSpaces(view);
          openMenuAtCursor(view, scopedToFence);
          return true;
        },
      },
      {
        key: "Space",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty || !inBlock(view, selection.from)) return false;

          const line = view.state.doc.lineAt(selection.from);
          const before = line.text.slice(0, selection.from - line.from);
          if (before !== "") return false;

          view.dispatch({
            changes: { from: selection.from, insert: " " },
            selection: { anchor: selection.from + 1 },
          });
          openMenuAtCursor(view, scopedToFence);
          return true;
        },
      },
      {
        key: ":",
        run: (view) => {
          const selection = view.state.selection.main;
          if (!selection.empty || !inBlock(view, selection.from)) return false;

          const line = view.state.doc.lineAt(selection.from);
          const before = line.text.slice(0, selection.from - line.from);
          if (!/^\s*[\w-]+\s*$/.test(before)) return false;

          const key = before.trim();
          if (valueOptionsFor(key).length === 0) return false;

          view.dispatch({
            changes: { from: selection.from, insert: ":" },
            selection: { anchor: selection.from + 1 },
          });
          openMenuAtCursor(view, scopedToFence);
          return true;
        },
      },
    ]),
  );
}

const WORD_BEFORE_RE = /^[ \t]*([A-Za-z_][\w-]*)$/;

/**
 * Markdown notes only: typing a key/value prefix inside the block re-opens
 * the same floating menu, filtered by the typed text. This replaces the
 * EditorSuggest popup so notes never show two stacked suggestion windows.
 */
export function createFrontmatterTypingMenu(
  inMermaid: (view: EditorView, pos: number) => boolean,
  scopedToFence: boolean,
): Extension {
  return ViewPlugin.fromClass(
    class {
      /**
       * IME fix: while a composition is active its keystrokes must not open
       * the menu (they drive the candidate window), but the commit update
       * often carries no doc change — so re-evaluate when composing ends.
       */
      private wasComposing = false;
      private scheduled = false;

      update(update: ViewUpdate) {
        const composing = update.view.composing;
        const compositionEnded = this.wasComposing && !composing;
        this.wasComposing = composing;
        if (composing) return;
        if (!update.docChanged && !compositionEnded) return;
        if (
          update.transactions.some((tr) =>
            tr.annotation(normalizedIndentAnnotation),
          )
        ) {
          return;
        }
        if (isInsertGuardActive()) return;
        if (this.scheduled) return;

        this.scheduled = true;
        const view = update.view;
        // `openFrontmatterMenu` positions itself through `view.coordsAtPos()`,
        // which throws when called during an editor update. Defer to a
        // microtask so the new menu is placed after the update completes.
        queueMicrotask(() => {
          this.scheduled = false;
          if (!view.dom.isConnected) return;
          this.openFilteredMenu(view);
        });
      }

      private openFilteredMenu(view: EditorView): void {
        if (isInsertGuardActive()) return;

        const selection = view.state.selection.main;
        if (!selection.empty) return;

        const pos = selection.from;
        if (!inMermaid(view, pos)) return;

        const line = view.state.doc.lineAt(pos);
        const before = line.text.slice(0, pos - line.from);
        const frontmatter = frontmatterAt(view, pos, scopedToFence);
        if (!frontmatter) return;

        let typed: string;
        if (frontmatter.kind === "values") {
          // Value lines look like `theme:b` / `theme: b`: the typed prefix
          // comes from the completion state, not from a bare-word regex.
          typed = frontmatter.partial.toLowerCase();
          if (!typed) return;
          const options = valueOptionsFor(frontmatter.key);
          if (options.some((value) => value.toLowerCase() === typed)) return;
        } else {
          const word = WORD_BEFORE_RE.exec(before);
          if (!word) return;
          typed = word[1].toLowerCase();
        }

        const items = menuItems(frontmatter).filter((item) =>
          item.label.toLowerCase().startsWith(typed),
        );
        if (items.length > 0) {
          openFrontmatterMenu(view, pos, items, {
            replaceBefore: typed.length,
          });
        }
      }
    },
  );
}
