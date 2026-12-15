import { moment } from "obsidian";
import type { DiagramTemplate } from "./templates";
import {
  configKeyName,
  configValueName,
  symbolKindName,
} from "./analysis/config-names";

const EN = {
  "command.insertDiagram": "Insert Mermaid diagram",
  "command.newFile": "New Mermaid file",
  "command.changeType": "Change Mermaid diagram type at cursor",
  "ribbon.newFile": "New Mermaid diagram",
  "fileMenu.newMermaid": "New Mermaid diagram",

  "notice.takeOverEnabled": "Mermaid Scribe now handles .mmd and .mermaid files.",
  "notice.takeOverDisabled": "Mermaid Scribe released .mmd and .mermaid files.",
  "notice.takeOverCannotRelease":
    "This Obsidian version cannot release extensions at runtime. Reload Mermaid Scribe to apply the setting.",
  "notice.takeOverReleaseFailed":
    "Could not release the extensions. Reload Mermaid Scribe to apply the setting.",
  "notice.reloadUnavailable":
    "Reload Mermaid Scribe from Settings → Community plugins, or restart Obsidian.",
  "notice.reloadFailed":
    "Could not reload automatically. Reload it from Settings → Community plugins.",
  "notice.headerInserted":
    "First line is not a recognized header; inserting a new header.",

  "modal.typePlaceholder": "Select a Mermaid diagram type...",
  "confirm.title": "Replace the whole diagram?",
  "confirm.body":
    "The current content will be replaced with the {type} template. You can undo this change afterward.",
  "confirm.replace": "Replace",
  "confirm.cancel": "Cancel",

  "export.title": "Export diagram",
  "export.preview": "Preview",
  "export.format": "Format",
  "export.size": "Size",
  "export.transparent": "Transparent background",
  "export.cancel": "Cancel",
  "export.button": "Export",
  "toolbar.download": "Download",
  "preview.zoomIn": "Zoom in",
  "preview.zoomOut": "Zoom out",
  "preview.reset": "Reset view",
  "command.insertColor": "Insert Mermaid color",
  "color.title": "Pick a color",
  "color.cancel": "Cancel",
  "color.insert": "Insert",
  "color.invalid": "Enter a hex, rgb() or rgba() color, like #ff8800 or rgba(255, 136, 0, 0.5).",
  "color.pickFromHash": "Pick a color…",
  "color.moreColors": "More colors…",
  "color.literalHash": "Type # manually",
  "color.quickStyles": "Quick styles",
  "color.standardColors": "Standard colors",
  "color.alpha": "Opacity",
  "completion.colorDetail": "Mermaid color",
  "notice.colorOutsideFence": "Place the cursor inside a Mermaid code block.",
  "export.saveTitle": "Save diagram",
  "export.filterSvg": "SVG files",
  "export.filterPng": "PNG files",
  "export.empty": "Nothing to export.",
  "export.done": "Exported to {path}",
  "export.failed": "Export failed: {message}",
  "export.decodeFailed": "SVG image decode failed.",
  "export.pngEncodeFailed": "PNG encoding failed.",
  "export.canvasUnavailable": "Canvas 2D is unavailable.",

  "completion.templateDetail": "Insert diagram template",
  "completion.keywordDetail": "Mermaid keyword",
  "completion.notePosition": "Note position",
  "completion.styleAttribute": "Style attribute",
  "completion.arrowDetail": "Mermaid arrow",
  "completion.symbolDetail": "{kind} · line {line}",
  "completion.frontmatterSnippet": "Diagram config block (---)",
  "completion.frontmatterKey": "Config key",
  "completion.frontmatterValue": "Config value",
  "hover.definition": "Defined as {kind} · line {line}",

  "embed.missing": "Could not find {path}.",
  "embed.empty": "Diagram is empty.",
  "diagnostics.themeVariablesRequiresBase":
    'themeVariables only take effect when theme is "base".',
  "diagnostics.frontmatterQuoteColor":
    'Values starting with "#" are treated as YAML comments; wrap them in quotes, like "#d5e8d4".',
  "diagnostics.frontmatterUnbalancedQuote":
    "Missing closing quote in this value.",
  "diagnostics.frontmatterThemeIgnored":
    'Obsidian rendering ignores the diagram theme from frontmatter. Switch "Diagram theme source" to frontmatter to use it.',

  "settings.takeOver.name": "Take over .mmd and .mermaid files",
  "settings.takeOver.desc":
    "Open .mmd and .mermaid files in Mermaid Scribe's split editor. Turn this off if another Mermaid plugin should handle these files.",
  "settings.group.preview": "Preview",
  "settings.group.markdownEditor": "Markdown editor",
  "settings.group.diagnostics": "Diagnostics",
  "settings.group.maintenance": "Maintenance",
  "settings.status.name": "Extension status",
  "settings.status.active": "Mermaid Scribe currently handles .mmd and .mermaid files.",
  "settings.status.inactive":
    "Mermaid Scribe currently does not handle .mmd or .mermaid files.",
  "settings.status.reloadHint": " Reload the plugin to apply the pending change.",
  "settings.debounce.name": "Preview debounce",
  "settings.debounce.desc":
    "Delay before re-rendering the preview after you stop typing, in milliseconds.",
  "settings.defaultType.name": "Default diagram type",
  "settings.defaultType.desc":
    "Used for new Mermaid files and preselected when inserting a diagram.",
  "settings.mdHighlight.name": "Highlight mermaid blocks in Markdown",
  "settings.mdHighlight.desc": "Applies to open notes after the next edit.",
  "settings.themeSource.name": "Diagram theme source",
  "settings.themeSource.desc":
    "Follow Obsidian draws diagrams with the app appearance; frontmatter uses the diagram's own config block for .mmd previews and embeds (experimental). Note code fences inside notes always follow Obsidian.",
  "settings.themeSource.obsidian": "Follow Obsidian (default)",
  "settings.themeSource.frontmatter": "Use diagram frontmatter (experimental)",
  "settings.mdCompletion.name": "Complete mermaid blocks in Markdown",
  "settings.mdCompletion.desc": "Applies to open notes after the next edit.",
  "settings.diagnostics.name": "Syntax diagnostics",
  "settings.diagnostics.available":
    "Parsing uses the Mermaid library bundled with Obsidian.",
  "settings.diagnostics.unavailable":
    "Obsidian's Mermaid parser is not available; only preview errors are shown.",
  "settings.reload.name": "Reload Mermaid Scribe",
  "settings.reload.desc":
    "Apply extension ownership changes, or hand the extensions back to another plugin.",
  "settings.reload.button": "Reload",
} as const;

export type MessageKey = keyof typeof EN;

const ZH_CN: Record<MessageKey, string> = {
  "command.insertDiagram": "插入 Mermaid 图",
  "command.newFile": "新建 Mermaid 文件",
  "command.changeType": "更改光标处的 Mermaid 图类型",
  "ribbon.newFile": "新建 Mermaid 图",
  "fileMenu.newMermaid": "新建 Mermaid 图",

  "notice.takeOverEnabled": "Mermaid Scribe 已接管 .mmd 与 .mermaid 文件。",
  "notice.takeOverDisabled": "Mermaid Scribe 已释放 .mmd 与 .mermaid 文件。",
  "notice.takeOverCannotRelease":
    "当前 Obsidian 版本不支持运行时释放扩展名，请重新加载 Mermaid Scribe 以应用设置。",
  "notice.takeOverReleaseFailed":
    "释放扩展名失败，请重新加载 Mermaid Scribe 以应用设置。",
  "notice.reloadUnavailable":
    "请在「设置 → 第三方插件」中重新加载 Mermaid Scribe，或重启 Obsidian。",
  "notice.reloadFailed":
    "自动重新加载失败，请在「设置 → 第三方插件」中手动重新加载。",
  "notice.headerInserted": "首行不是可识别的图类型，已在首行插入新类型。",

  "modal.typePlaceholder": "选择 Mermaid 图类型…",
  "confirm.title": "替换整个图？",
  "confirm.body": "当前内容将被替换为「{type}」模板，替换后仍可撤销。",
  "confirm.replace": "替换",
  "confirm.cancel": "取消",

  "export.title": "导出图表",
  "export.preview": "预览",
  "export.format": "格式",
  "export.size": "大小",
  "export.transparent": "透明背景",
  "export.cancel": "取消",
  "export.button": "导出",
  "toolbar.download": "下载",
  "preview.zoomIn": "放大",
  "preview.zoomOut": "缩小",
  "preview.reset": "重置视图",
  "command.insertColor": "插入 Mermaid 颜色",
  "color.title": "选择颜色",
  "color.cancel": "取消",
  "color.insert": "插入",
  "color.invalid": "请输入 hex、rgb() 或 rgba() 颜色，如 #ff8800 或 rgba(255, 136, 0, 0.5)。",
  "color.pickFromHash": "选择颜色…",
  "color.moreColors": "更多颜色…",
  "color.literalHash": "手动输入 #",
  "color.quickStyles": "快速样式",
  "color.standardColors": "标准颜色",
  "color.alpha": "不透明度",
  "completion.colorDetail": "Mermaid 颜色",
  "notice.colorOutsideFence": "请将光标放在 Mermaid 代码块内。",
  "export.saveTitle": "保存图表",
  "export.filterSvg": "SVG 文件",
  "export.filterPng": "PNG 文件",
  "export.empty": "没有可导出的内容。",
  "export.done": "已导出到 {path}",
  "export.failed": "导出失败：{message}",
  "export.decodeFailed": "SVG 图片解码失败。",
  "export.pngEncodeFailed": "PNG 编码失败。",
  "export.canvasUnavailable": "Canvas 2D 不可用。",

  "completion.templateDetail": "插入图类型模板",
  "completion.keywordDetail": "Mermaid 关键字",
  "completion.notePosition": "Note 位置",
  "completion.styleAttribute": "样式属性",
  "completion.arrowDetail": "Mermaid 箭头",
  "completion.symbolDetail": "{kind} · 第 {line} 行",
  "completion.frontmatterSnippet": "图表配置块（---）",
  "completion.frontmatterKey": "配置项",
  "completion.frontmatterValue": "配置值",
  "hover.definition": "定义：{kind} · 第 {line} 行",

  "embed.missing": "找不到 {path}。",
  "embed.empty": "图为空。",
  "diagnostics.themeVariablesRequiresBase":
    "themeVariables 仅在 theme: base 时生效。",
  "diagnostics.frontmatterQuoteColor":
    "以 # 开头的值会被 YAML 当作注释，请用引号包裹，如 \"#d5e8d4\"。",
  "diagnostics.frontmatterUnbalancedQuote": "值的引号未闭合。",
  "diagnostics.frontmatterThemeIgnored":
    "Obsidian 渲染会忽略配置块中的 theme（跟随应用外观）。可在设置中将「图表主题来源」切到「使用图内 frontmatter」。",

  "settings.takeOver.name": "接管 .mmd 与 .mermaid 文件",
  "settings.takeOver.desc":
    "使用分栏编辑器打开 .mmd 与 .mermaid 文件；如需由其他 Mermaid 插件接管，请关闭此项。",
  "settings.group.preview": "预览",
  "settings.group.markdownEditor": "Markdown 编辑器",
  "settings.group.diagnostics": "诊断",
  "settings.group.maintenance": "维护",
  "settings.status.name": "扩展名状态",
  "settings.status.active": "Mermaid Scribe 当前接管 .mmd 与 .mermaid 文件。",
  "settings.status.inactive": "Mermaid Scribe 当前未接管 .mmd 与 .mermaid 文件。",
  "settings.status.reloadHint": " 重新加载插件后生效。",
  "settings.debounce.name": "预览防抖",
  "settings.debounce.desc": "停止输入后延迟多少毫秒重新渲染预览。",
  "settings.defaultType.name": "默认图类型",
  "settings.defaultType.desc": "用于新建 Mermaid 文件，并在插入图时作为默认选项。",
  "settings.mdHighlight.name": "Markdown 内高亮",
  "settings.mdHighlight.desc": "对已打开的笔记在下一次编辑后生效。",
  "settings.themeSource.name": "图表主题来源",
  "settings.themeSource.desc":
    "跟随 Obsidian：预览与嵌入按应用外观渲染；使用图内 frontmatter：.mmd 预览与嵌入按配置块中的 theme 渲染（实验性）。注意：笔记内的 mermaid 代码块始终跟随 Obsidian。",
  "settings.themeSource.obsidian": "跟随 Obsidian（默认）",
  "settings.themeSource.frontmatter": "使用图内 frontmatter（实验）",
  "settings.mdCompletion.name": "Markdown 内补全",
  "settings.mdCompletion.desc": "对已打开的笔记在下一次编辑后生效。",
  "settings.diagnostics.name": "语法诊断",
  "settings.diagnostics.available": "使用 Obsidian 内置的 Mermaid 进行解析。",
  "settings.diagnostics.unavailable":
    "Obsidian 的 Mermaid 解析器不可用，仅显示预览错误。",
  "settings.reload.name": "重新加载 Mermaid Scribe",
  "settings.reload.desc": "应用扩展名归属变更，或将扩展名交还其他插件。",
  "settings.reload.button": "重新加载",
};

export type LocaleId = "en" | "zh-cn";

let cachedLocale: LocaleId | null = null;

export function getLocale(): LocaleId {
  if (cachedLocale) return cachedLocale;

  let locale = "en";
  try {
    locale = moment.locale() || "en";
  } catch {
    locale = "en";
  }

  cachedLocale = locale.toLowerCase().startsWith("zh") ? "zh-cn" : "en";
  return cachedLocale;
}

export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
): string {
  const dictionary = getLocale() === "zh-cn" ? ZH_CN : EN;
  let text: string = dictionary[key] ?? EN[key] ?? key;

  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }

  return text;
}

export function templateLabel(template: DiagramTemplate): string {
  return getLocale() === "zh-cn" ? template.zhLabel : template.label;
}

export function configKeyLabel(key: string): string | undefined {
  return configKeyName(key, getLocale());
}

export function configValueLabel(value: string): string | undefined {
  return configValueName(value, getLocale());
}

export function symbolKindLabel(kind: string): string {
  return symbolKindName(kind, getLocale());
}
