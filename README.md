# Mermaid Scribe

[中文说明](README.zh-CN.md)

An Obsidian plugin that turns `.mmd` / `.mermaid` files into a split editor with
live preview, and upgrades `` ```mermaid `` code blocks in Markdown notes with
highlighting, completion and inline diagnostics.

Mermaid Scribe focuses on the **editing experience**: rendering is delegated to
Obsidian's built-in Mermaid renderer, so previews always match the rest of your
vault.

## Features

- **Split editor for `.mmd` / `.mermaid` files** — CodeMirror 6 editor with line
  numbers, folding, undo history and a live preview (250 ms debounce by default).
  Drag the divider between editor and preview with a mouse or touch to resize;
  double-click it to restore the 50/50 split. The ratio is remembered in the vault.
- **Diagram type toolbar** — switch the diagram type from the toolbar; the whole
  document is replaced with the new template after a confirmation dialog.
- **Syntax highlighting** — `` ```mermaid `` fences in notes and `.mmd` editors
  highlight comments, strings, arrows, keywords and more. State diagrams
  (`stateDiagram` / `stateDiagram-v2`) highlight keywords, pseudo-states,
  arrows and colons, state labels, comments and numbers in both `.mmd` files
  and Markdown fences, including diagrams with a YAML frontmatter block.
- **Completion and hover** — diagram templates, keywords and arrows plus symbols
  parsed from the current diagram (nodes, participants, classes, entities,
  states, tasks, slices and more, searchable by alias); hover a symbol to see
  where it is defined. Press `Tab`, `Enter`, `Space` or `:` inside mermaid
  code (notes or `.mmd`) to open completion; candidates rank by full-word
  prefix, word prefix and substring. Beyond regular keywords it supports:
  - style properties, color values and pickers inside `classDef` / `style` /
    `linkStyle`, continuing with the next property after a color is picked,
    plus swatches and pickers for `themeVariables` colors;
  - symbol targets after arrows, `note`, `activate` and `deactivate`, while
    keeping multi-line `note` options for state and sequence diagrams;
  - directions with a specific explanation after `direction`, and theme and
    config key/value completion inside `%%{init: ...}%%` directives.
  Every completion window — typing, key-triggered and the config block — uses
  the same single-row popup: inserted text on the left, friendly name
  right-aligned, item type at the far right. Turning off **Complete mermaid
  blocks in Markdown** also closes these popups and config completion in
  notes; native `.mmd` completion is unaffected.
- **Config frontmatter** — mermaid `--- ... ---` YAML blocks (`title`,
  `config.theme`, …) are highlighted; diagram-type detection and the
  "change type" command skip the block (switching types keeps it). Typing
  `---` on the first line offers a ready-made config block. Inside the block
  keys complete by level (`config:` → `theme` / `themeVariables` / …, plus
  each diagram type's sub-config and theme variables), and
  value candidates pop up right after `key:` (`theme:` → `default` /
  `forest` / `dark` / `neutral` / `base`, `look:` → `classic` / `handDrawn`,
  `layout:` → `dagre` / `elk`). Items are single rows: inserted text with its
  friendly name on the right and the item type at the far right (e.g.
  `title:` · 标题 · 配置项). Press `Tab` on a line inside the block to
  indent and open the key/value candidates (arrow keys + Enter or mouse).
  Values starting with `#` are treated as YAML comments, so they need
  quotes — the editor warns when they are missing.
  Note: mermaid only applies `themeVariables`
  when `theme` is `base` — the plugin warns when they are combined with
  another theme. Obsidian rendering ignores the diagram theme from
  frontmatter; the editor shows an info hint for it, and the
  **Diagram theme source** setting can switch `.mmd` previews and embeds to
  the frontmatter theme. For sequence diagrams the arrows use `signalColor`
  and the lifelines `actorLineColor` (`lineColor` does not affect them).
- **Diagnostics** — Mermaid parse errors are underlined at the offending line
  using the Mermaid library bundled with Obsidian.
- **Export** — save the current diagram as SVG or 2x PNG next to the source file.
- **Copy diagram** — rendered Markdown blocks and `.mmd` split previews get a copy
  control in the top-left of the preview toolbar, and the fullscreen action bar
  gets the same control. The main button reuses the last format (PNG 2x by
  default); the dropdown switches between PNG and SVG. Both formats have a white
  background and copy directly to the clipboard without opening the export
  dialog.
- **Color picker** — type `#` inside mermaid blocks (notes or `.mmd`) to open
  the same swatch menu: draw.io quick styles, "More colors…" for the full
  picker, and "Type # manually". Typing `(` right after `rgb` / `rgba` inserts
  the parenthesis and opens the same menu for the numeric components (the
  closing `)` is added automatically). Insertion is format-aware: on `rect`
  lines or inside `rgb(` / `rgba(` it writes `rgb(r, g, b)` /
  `rgba(r, g, b, 1)`; elsewhere hex. Picking a color for a newly opened
  `rect` also closes it with a same-indent `end` and leaves an empty content
  line ready for typing. The picker accepts hex, `rgb()` /
  `rgba()` or bare components. Also available from the `.mmd` toolbar and
  the `Insert Mermaid color` command.
- **Embeds** — `![[diagram.mmd]]` renders in Live Preview and reading view,
  and refreshes automatically when the diagram file changes.
- **Fullscreen viewer** — hover a rendered Mermaid block in a Markdown note
  or an `![[diagram.mmd]]` embed to reveal a fullscreen button at the
  top-right corner. Clicking it opens a dark lightbox with grab-to-pan
  dragging, pointer-anchored wheel zoom (50%–400%) rendered as a lossless
  vector SVG at the actual zoomed size (light-palette diagrams get a white
  background), a copy button (PNG / SVG), a download button (SVG / PNG through the export dialog), a
  reset-view button (also double-click or `0`) and keyboard shortcuts (`+`,
  `-`, `Esc`).
- **Release notes** — after the plugin updates and a new version loads, a
  one-time notice offers to show what changed. Clicking **View what's new**
  fetches public release notes from GitHub only at that moment. The
  **About** section in Settings offers the same view at any time,
  with up to the 5 most recent stable releases shown in Chinese or English.
  Fresh installs do not show an automatic update notice.
- **Localized settings** — the settings UI follows Obsidian's language
  (English and Simplified Chinese).
- **Commands**
  - `Insert Mermaid diagram` — pick a type and insert a template block.
  - `New Mermaid file` — create an `.mmd` file next to the active note.
  - `Change Mermaid diagram type at cursor`.
  - `Insert Mermaid color` — pick a color and insert its hex value (inside
    Mermaid blocks).

## Installation

### Community plugins

Once the community listing is approved: **Settings → Community plugins →
Browse**, search for **Mermaid Scribe** and install.

### Manual

1. Download or build `main.js`, `manifest.json` and `styles.css`.
2. Copy them into `<vault>/.obsidian/plugins/mermaid-scribe/`.
3. Enable **Mermaid Scribe** in **Settings → Community plugins**.

### BRAT

Add `Kulei007/obsidian-mermaid-scribe` in [BRAT](https://github.com/TfTHacker/obsidian42-brat).

## Settings

| Setting | Default | Description |
|---|---|---|
| Take over `.mmd` / `.mermaid` files | On | Open these files in the split editor. Turn off if another plugin should own them. |
| Preview debounce | 250 ms | Delay before the preview re-renders after typing. |
| Default diagram type | `flowchart TD` | Used for new files and to preselect the insert dialog. |
| Diagram theme source | Follow Obsidian | `frontmatter` renders `.mmd` previews and embeds with the diagram's own `---` config (experimental). Code fences inside notes always follow Obsidian. |
| Diagram alignment | Left | Alignment of rendered diagrams inside Markdown code blocks and `![[x.mmd]]` embeds; the `.mmd` split preview always fits and centers. Takes effect immediately. |
| Highlight mermaid blocks in Markdown | On | Toggles fence highlighting in notes. |
| Complete mermaid blocks in Markdown | On | Toggles fence completion in notes. |
| Syntax diagnostics | — | Shows whether Obsidian's bundled Mermaid parser is available. |
| What's new | — | A button under **About**; on click, fetches notes for up to the 5 most recent stable releases from GitHub |

The settings UI follows Obsidian's interface language (English or Simplified
Chinese) and switches automatically with the app language.
**What's new** is read-only: it never checks for or installs plugin updates and
only goes online when the button is clicked.

## Coexistence with other Mermaid plugins

Only one plugin should own the `.mmd` / `.mermaid` extensions at a time.

- If *Mermaid View* (or a similar plugin) is installed, keep takeover enabled in
  **either** this plugin **or** the other one — not both.
- To hand the extensions back: turn off **Take over .mmd and .mermaid files** in
  this plugin and reload it. The other plugin can then claim the extensions;
  restart Obsidian if it still does not react.
- When this plugin owns the files, embeds (`![[diagram.mmd]]`) and syntax
  diagnostics keep working regardless of the takeover setting.

## Compatibility

- Rendering uses Obsidian's built-in Mermaid; no Mermaid copy is bundled, so
  previews match Obsidian's own rendering and theme.
- `![[diagram.mmd]]` embeds render in both Live Preview and reading view, and
  refresh automatically when the diagram file is modified.
- Syntax diagnostics depend on `window.mermaid`, which Obsidian exposes to
  plugins. If a future Obsidian version removes it, diagnostics degrade to
  preview error messages only.
- The plugin uses the Mermaid implementation Obsidian exposes to plugins
  (`window.mermaid`) for diagnostics, exports and the optional frontmatter
  theme, and Obsidian's internal embed registration for `![[diagram.mmd]]`.
  All usages are feature-detected and degrade gracefully: embeds fall back to
  a reading-view post processor, and diagnostics, export and theme source
  fall back to Obsidian's rendering. Apart from the on-demand release-notes
  request described under **Network & privacy**, no data leaves your vault.
- Desktop only: the plugin sets `isDesktopOnly` because these platform hooks
  have not been verified on mobile.

## Network & privacy

- The plugin does not poll in the background or check versions automatically.
  Only when the user clicks **View what's new** does it use Obsidian's
  `requestUrl` to fetch the public
  `api.github.com/repos/Kulei007/obsidian-mermaid-scribe/releases` endpoint.
- The request only reads this plugin's public release titles, bodies and
  links. It does not send notes, vault contents, settings or user identifiers,
  and does not need a GitHub token.
- Fetched notes are used only to render the dialog. Successful responses are
  cached briefly in memory (about 5 minutes); notes are never written to
  `data.json` or the vault. Only a last-seen version marker for the one-time
  update notice is stored in the plugin data file, which also holds the
  plugin's settings.
- Failed, timed-out or malformed responses show a fallback message with a link
  to GitHub.
- The plugin's own updates remain managed by Obsidian or BRAT. This feature
  only displays release notes.
- The copy-diagram feature writes the diagram (PNG or SVG) to the system
  clipboard only when the user clicks copy or selects a format. It does not
  read or upload other clipboard contents.

## Development

```bash
npm install
npm run dev        # watch build
npm run build      # typecheck + production build (main.js)
npm run typecheck
```

CodeMirror 6 packages are treated as runtime externals provided by Obsidian;
only `codemirror-lang-mermaid` is bundled.

## Acknowledgements

- [codemirror-lang-mermaid](https://github.com/inspirnathan/codemirror-lang-mermaid)
  (MIT, © Nathan Vaughn) — Mermaid language support for the `.mmd` editor,
  bundled into `main.js`.
- [CodeMirror 6](https://codemirror.net/) (MIT) — editor framework, provided by
  Obsidian at runtime (not bundled).
- [Mermaid](https://mermaid.js.org/) (MIT) — renderer and parser, provided by
  Obsidian at runtime (not bundled).
- [Obsidian Sample Plugin](https://github.com/obsidianmd/obsidian-sample-plugin)
  (ISC, © Dynalist Inc.) — build scaffold this project started from.

Full license texts are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE)
