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
  "blockEditor.mode": "Code block view",
  "blockEditor.codeOnly": "Code",
  "blockEditor.livePreview": "Preview",
  "blockEditor.loading": "Rendering…",
  "blockEditor.empty": "Diagram is empty.",
  "toolbar.viewMode": "View mode",
  "toolbar.modeCode": "Code",
  "toolbar.modeSplit": "Split",
  "toolbar.modePreview": "Preview",
  "split.resize": "Resize code and preview panes",
  "split.resetHint":
    "Drag to resize panes; double-click to reset to 1:1",
  "editor.wrapLines": "Wrap lines",
  "editor.noWrapLines": "No wrap",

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
  "update.notice.description":
    "Updated successfully. View what's new in this version.",
  "update.notice.view": "View what's new",
  "update.notice.dismiss": "Dismiss",

  "updates.title": "What's new",
  "updates.subtitle.updated": "Updated to {version}",
  "updates.subtitle.recent":
    "Up to the 5 most recent stable releases from GitHub.",
  "updates.loading": "Fetching release notes…",
  "updates.unavailable":
    "Release notes are unavailable right now. Please view them on GitHub.",
  "updates.currentVersion": "Current version",
  "updates.openGithub": "View full release notes on GitHub",
  "updates.close": "Close",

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
  "copy.button": "Copy diagram",
  "copy.buttonPng": "Copy as PNG (2×, white background)",
  "copy.buttonSvg": "Copy as SVG vector image",
  "copy.menuLabel": "Choose copy format",
  "copy.menuTitle": "Copy diagram",
  "copy.png": "PNG",
  "copy.pngDetail": "2× resolution · white background",
  "copy.svg": "SVG",
  "copy.svgDetail": "White background · vector · scales without blur",
  "copy.copying": "Copying…",
  "copy.copiedPng": "Copied PNG (2×, white background)",
  "copy.copiedSvg": "Copied SVG (white background, vector)",
  "copy.failed": "Copy failed: {message}",
  "copy.clipboardUnavailable": "Clipboard access is unavailable in this environment.",
  "preview.zoomIn": "Zoom in",
  "preview.zoomOut": "Zoom out",
  "preview.reset": "Reset view",
  "fullscreen.open": "View fullscreen",
  "fullscreen.close": "Close fullscreen",
  "fullscreen.zoomHint": "Wheel: zoom · Drag: pan · Double-click: 1×/2×",
  "fullscreen.escHint": "ESC to exit",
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
  "color.editSwatch": "Change color",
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
  "completion.noteMultiLine": "Multi-line (end note)",
  "completion.styleAttribute": "Style attribute",
  "completion.styleValue": "Style value",
  "completion.directionDetail": "Diagram direction",
  "completion.initKey": "Init config key",
  "completion.initValue": "Init config value",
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
  "settings.group.updates": "About",
  "settings.version.name": "Current version",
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
  "settings.alignment.name": "Diagram alignment",
  "settings.alignment.desc":
    "Alignment of rendered diagrams inside Markdown code blocks and ![[x.mmd]] embeds. The .mmd split-preview pane always fits and centers. Takes effect immediately.",
  "settings.alignment.left": "Left",
  "settings.alignment.center": "Center",
  "settings.alignment.right": "Right",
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
  "settings.updates.name": "What's new",
  "settings.updates.desc":
    "View release notes for up to the 5 most recent versions. Fetched from GitHub when you click, so an internet connection is required.",
  "settings.updates.button": "View what's new",
} as const;

export type MessageKey = keyof typeof EN;

const ZH_CN: Record<MessageKey, string> = {
  "command.insertDiagram": "插入 Mermaid 图",
  "command.newFile": "新建 Mermaid 文件",
  "command.changeType": "更改光标处的 Mermaid 图类型",
  "ribbon.newFile": "新建 Mermaid 图",
  "fileMenu.newMermaid": "新建 Mermaid 图",
  "blockEditor.mode": "代码块视图",
  "blockEditor.codeOnly": "代码",
  "blockEditor.livePreview": "预览",
  "blockEditor.loading": "渲染中…",
  "blockEditor.empty": "图为空。",
  "toolbar.viewMode": "视图模式",
  "toolbar.modeCode": "代码",
  "toolbar.modeSplit": "分屏",
  "toolbar.modePreview": "预览",
  "split.resize": "调整代码与预览分屏大小",
  "split.resetHint": "拖动调整分屏大小；双击恢复 1:1",
  "editor.wrapLines": "换行显示",
  "editor.noWrapLines": "不换行",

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
  "update.notice.description": "已更新成功。查看本次版本的更新内容。",
  "update.notice.view": "查看更新内容",
  "update.notice.dismiss": "关闭",

  "updates.title": "更新内容",
  "updates.subtitle.updated": "已更新到 {version}",
  "updates.subtitle.recent": "最近最多 5 个正式版本（来自 GitHub）。",
  "updates.loading": "正在获取更新内容…",
  "updates.unavailable": "暂时无法获取更新内容，请前往 GitHub 查看",
  "updates.currentVersion": "当前版本",
  "updates.openGithub": "在 GitHub 查看完整发布说明",
  "updates.close": "关闭",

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
  "copy.button": "复制图表",
  "copy.buttonPng": "复制为 PNG（2×，白色背景）",
  "copy.buttonSvg": "复制为 SVG 矢量图",
  "copy.menuLabel": "选择复制格式",
  "copy.menuTitle": "复制图表",
  "copy.png": "PNG",
  "copy.pngDetail": "2× 高清 · 白色背景",
  "copy.svg": "SVG",
  "copy.svgDetail": "白底 · 矢量图 · 任意缩放不失真",
  "copy.copying": "正在复制…",
  "copy.copiedPng": "已复制 PNG（2×，白底）",
  "copy.copiedSvg": "已复制 SVG（白底矢量图）",
  "copy.failed": "复制失败：{message}",
  "copy.clipboardUnavailable": "当前环境无法访问剪贴板。",
  "preview.zoomIn": "放大",
  "preview.zoomOut": "缩小",
  "preview.reset": "重置视图",
  "fullscreen.open": "全屏查看",
  "fullscreen.close": "关闭全屏",
  "fullscreen.zoomHint": "滚轮缩放 · 拖拽平移 · 双击 1×/2×",
  "fullscreen.escHint": "ESC 退出",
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
  "color.editSwatch": "点击修改颜色",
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
  "completion.noteMultiLine": "多行（end note）",
  "completion.styleAttribute": "样式属性",
  "completion.styleValue": "样式值",
  "completion.directionDetail": "图表方向",
  "completion.initKey": "初始化配置项",
  "completion.initValue": "初始化配置值",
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
  "settings.group.updates": "关于",
  "settings.version.name": "当前版本",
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
  "settings.alignment.name": "渲染对齐",
  "settings.alignment.desc":
    "Markdown 代码块与 ![[x.mmd]] 嵌入中渲染图的对齐方式；.mmd 分栏预览始终自适应居中。修改后即时生效。",
  "settings.alignment.left": "左对齐",
  "settings.alignment.center": "居中",
  "settings.alignment.right": "右对齐",
  "settings.mdCompletion.name": "Markdown 内补全",
  "settings.mdCompletion.desc": "对已打开的笔记在下一次编辑后生效。",
  "settings.diagnostics.name": "语法诊断",
  "settings.diagnostics.available": "使用 Obsidian 内置的 Mermaid 进行解析。",
  "settings.diagnostics.unavailable":
    "Obsidian 的 Mermaid 解析器不可用，仅显示预览错误。",
  "settings.reload.name": "重新加载 Mermaid Scribe",
  "settings.reload.desc": "应用扩展名归属变更，或将扩展名交还其他插件。",
  "settings.reload.button": "重新加载",
  "settings.updates.name": "更新内容",
  "settings.updates.desc":
    "查看最近最多 5 个版本的更新说明；点击后从 GitHub 获取，需要联网。",
  "settings.updates.button": "查看更新内容",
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

const KEYWORD_DETAILS_ZH: Record<string, string> = {
  flowchart: "图表类型：流程图（新语法）",
  graph: "图表类型：流程图（graph 旧语法）",
  sequenceDiagram: "图表类型：时序图",
  classDiagram: "图表类型：类图",
  "stateDiagram-v2": "图表类型：状态图 v2",
  erDiagram: "图表类型：实体关系图",
  gantt: "图表类型：甘特图",
  pie: "图表类型：饼图",
  mindmap: "图表类型：思维导图",
  timeline: "图表类型：时间线",
  gitGraph: "图表类型：Git 分支图",
  journey: "图表类型：用户旅程图",
  quadrantChart: "图表类型：四象限图",
  "xychart-beta": "图表类型：XY 折线/柱状图",
  "block-beta": "图表类型：块图",
  "architecture-beta": "图表类型：架构图",
  "radar-beta": "图表类型：雷达图",
  "sankey-beta": "图表类型：桑基图",
  "treemap-beta": "图表类型：矩形树图",
  subgraph: "流程图：子图开始（需配 end）",
  end: "结束当前块（alt/opt/loop/subgraph 等）",
  participant: "时序图：声明参与者",
  actor: "时序图：声明角色（小人图标）",
  loop: "时序图：循环块（需配 end）",
  alt: "时序图：条件分支块（需配 else/end）",
  else: "时序图：alt 的另一分支",
  opt: "时序图：可选块（需配 end）",
  par: "时序图：并行块（需配 and/end）",
  and: "时序图：par 的并行分支",
  rect: "时序图：高亮区块（带 rgba 颜色）",
  note: "注释：over / right of / left of",
  classDef: "类图：定义样式类（fill/stroke）",
  class: "类图/流程图：应用样式类",
  style: "给节点设置样式（fill/stroke/color）",
  linkStyle: "按连线序号设置样式",
  click: "给节点绑定点击事件或链接",
  direction: "声明流程图方向（TB/BT/LR/RL）",
  title: "设置图表标题",
  section: "甘特图/旅程图：分段标题",
  dateFormat: "甘特图：日期输入格式",
  axisFormat: "甘特图：坐标轴日期格式",
  accTitle: "无障碍：图表标题",
  accDescr: "无障碍：图表描述",
  autonumber: "时序图：消息自动编号",
  activate: "时序图：激活生命线",
  deactivate: "时序图：取消激活生命线",
};

const KEYWORD_DETAILS_EN: Record<string, string> = {
  flowchart: "Diagram type: flowchart",
  graph: "Diagram type: flowchart (legacy graph)",
  sequenceDiagram: "Diagram type: sequence",
  classDiagram: "Diagram type: class",
  "stateDiagram-v2": "Diagram type: state v2",
  erDiagram: "Diagram type: entity-relationship",
  gantt: "Diagram type: Gantt",
  pie: "Diagram type: pie",
  mindmap: "Diagram type: mindmap",
  timeline: "Diagram type: timeline",
  gitGraph: "Diagram type: Git graph",
  journey: "Diagram type: user journey",
  quadrantChart: "Diagram type: quadrant",
  "xychart-beta": "Diagram type: XY line/bar chart",
  "block-beta": "Diagram type: block",
  "architecture-beta": "Diagram type: architecture",
  "radar-beta": "Diagram type: radar",
  "sankey-beta": "Diagram type: sankey",
  "treemap-beta": "Diagram type: treemap",
  subgraph: "Flowchart: start subgraph (close with end)",
  end: "Close block (alt/opt/loop/subgraph …)",
  participant: "Sequence: declare participant",
  actor: "Sequence: declare actor (stick figure)",
  loop: "Sequence: loop block (close with end)",
  alt: "Sequence: conditional block (else/end)",
  else: "Sequence: alternate branch of alt",
  opt: "Sequence: optional block (close with end)",
  par: "Sequence: parallel block (and/end)",
  and: "Sequence: parallel branch of par",
  rect: "Sequence: highlight block with rgba color",
  note: "Note: over / right of / left of",
  classDef: "Class: define a style class (fill/stroke)",
  class: "Class/flowchart: apply a style class",
  style: "Style a node (fill/stroke/color)",
  linkStyle: "Style links by index",
  click: "Bind click event/link to a node",
  direction: "Flowchart/subgraph direction (TB/BT/LR/RL)",
  title: "Set diagram title",
  section: "Gantt/journey: section heading",
  dateFormat: "Gantt: date input format",
  axisFormat: "Gantt: axis date format",
  accTitle: "Accessibility: diagram title",
  accDescr: "Accessibility: diagram description",
  autonumber: "Sequence: auto-number messages",
  activate: "Sequence: activate lifeline",
  deactivate: "Sequence: deactivate lifeline",
};

const ARROW_DETAILS_ZH: Record<string, string> = {
  "-->": "实线箭头（流程图/状态图）",
  "---": "实线无箭头（流程图/状态图）",
  "-.->": "虚线箭头（流程图）",
  "==>": "粗实线箭头（流程图）",
  "-->>": "虚线箭头（时序图返回）",
  "->>": "实线箭头（时序图消息）",
  "--x": "叉号端点连线",
  "--o": "圆点端点连线",
  "<--": "左向实线箭头",
  "->": "实线无箭头（时序图消息）",
  "--": "实线无箭头连线",
  "..>": "虚线依赖箭头（类图）",
  "||--o{": "ER 一对零或多（鸦爪）",
  "||--|{": "ER 一对一个或多个",
};

const ARROW_DETAILS_EN: Record<string, string> = {
  "-->": "Solid arrow (flowchart/state)",
  "---": "Solid line, no arrow (flowchart/state)",
  "-.->": "Dotted arrow (flowchart)",
  "==>": "Thick solid arrow (flowchart)",
  "-->>": "Dotted arrow (sequence reply)",
  "->>": "Solid arrow (sequence message)",
  "--x": "Cross-ended link",
  "--o": "Circle-ended link",
  "<--": "Left-pointing solid arrow",
  "->": "Solid line, no arrow (sequence message)",
  "--": "Solid line, no arrow",
  "..>": "Dotted dependency arrow (class)",
  "||--o{": "ER one to zero-or-many (crow's foot)",
  "||--|{": "ER one to one-or-many",
};

const ARROW_TYPE_DETAILS_ZH: Record<string, Record<string, string>> = {
  sequence: {
    "-->>": "虚线箭头（时序图返回）",
    "->>": "实线箭头（时序图消息）",
    "--x": "虚线叉号箭头（时序图）",
    "--o": "虚线圆点箭头（时序图）",
    "->": "实线无箭头（时序图消息）",
  },
  flowchart: {
    "-->": "实线箭头（流程图）",
    "---": "实线无箭头（流程图）",
    "-.->": "虚线箭头（流程图）",
    "==>": "粗实线箭头（流程图）",
    "--x": "实线叉号连线（流程图）",
    "--o": "实线圆点连线（流程图）",
  },
  state: {
    "-->": "状态转移箭头（状态图）",
  },
  class: {
    "-->": "关联箭头（类图）",
    "--": "实线关联（类图）",
    "..>": "虚线依赖箭头（类图）",
  },
  block: {
    "-->": "实线箭头（块图）",
    "---": "实线无箭头（块图）",
  },
  architecture: {
    "-->": "实线箭头（架构图）",
    "---": "实线无箭头（架构图）",
  },
};

const ARROW_TYPE_DETAILS_EN: Record<string, Record<string, string>> = {
  sequence: {
    "-->>": "Dotted arrow (sequence reply)",
    "->>": "Solid arrow (sequence message)",
    "--x": "Dotted cross arrow (sequence)",
    "--o": "Dotted circle arrow (sequence)",
    "->": "Solid line, no arrow (sequence message)",
  },
  flowchart: {
    "-->": "Solid arrow (flowchart)",
    "---": "Solid line, no arrow (flowchart)",
    "-.->": "Dotted arrow (flowchart)",
    "==>": "Thick solid arrow (flowchart)",
    "--x": "Solid cross link (flowchart)",
    "--o": "Solid circle link (flowchart)",
  },
  state: {
    "-->": "State transition arrow (state)",
  },
  class: {
    "-->": "Association arrow (class)",
    "--": "Solid association (class)",
    "..>": "Dotted dependency arrow (class)",
  },
  block: {
    "-->": "Solid arrow (block)",
    "---": "Solid line, no arrow (block)",
  },
  architecture: {
    "-->": "Solid arrow (architecture)",
    "---": "Solid line, no arrow (architecture)",
  },
};

export function keywordDetail(keyword: string): string {
  const map = getLocale() === "zh-cn" ? KEYWORD_DETAILS_ZH : KEYWORD_DETAILS_EN;
  return map[keyword] ?? keyword;
}

export function arrowDetail(
  arrow: string,
  diagramType?: string | null,
): string {
  const zh = getLocale() === "zh-cn";
  if (diagramType) {
    const overrides = zh ? ARROW_TYPE_DETAILS_ZH : ARROW_TYPE_DETAILS_EN;
    const detail = overrides[diagramType]?.[arrow];
    if (detail) return detail;
  }
  const map = zh ? ARROW_DETAILS_ZH : ARROW_DETAILS_EN;
  return map[arrow] ?? arrow;
}

const DIRECTION_DETAILS_ZH: Record<string, string> = {
  TB: "自上而下（Top → Bottom）",
  TD: "自上而下（Top → Down，TB 别名）",
  BT: "自下而上（Bottom → Top）",
  RL: "自右向左（Right → Left）",
  LR: "自左向右（Left → Right）",
};

const DIRECTION_DETAILS_EN: Record<string, string> = {
  TB: "Top to bottom (↓)",
  TD: "Top to down (alias of TB)",
  BT: "Bottom to top (↑)",
  RL: "Right to left (←)",
  LR: "Left to right (→)",
};

export function directionDetail(direction: string): string {
  const map =
    getLocale() === "zh-cn" ? DIRECTION_DETAILS_ZH : DIRECTION_DETAILS_EN;
  return map[direction] ?? t("completion.directionDetail");
}
