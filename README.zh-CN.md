# Mermaid Scribe

[English](README.md)

一个 Obsidian 插件：把 `.mmd` / `.mermaid` 文件变成带实时分栏预览的编辑器，
并增强 Markdown 笔记里 `` ```mermaid `` 代码块的高亮、补全与语法诊断。

Mermaid Scribe 专注**编辑体验**：渲染交给 Obsidian 内置的 Mermaid 渲染器，
预览效果与其他笔记中的 mermaid 完全一致。

## 功能

- **`.mmd` / `.mermaid` 分栏编辑** —— CodeMirror 6 编辑器，带行号、折叠、
  撤销历史与实时预览（默认 250ms 防抖）。
  可用鼠标或触控拖动编辑区与预览区的分隔线调整宽度；双击分隔线恢复 50/50。
  分屏比例会保存在当前库中。
- **图类型工具栏** —— 工具栏切换图类型时会先弹出确认，确认后用新模板
  整体替换文档内容。
- **语法高亮** —— 普通笔记中的 `` ```mermaid `` 代码块与 `.mmd` 编辑器支持
  注释、字符串、箭头、关键字等着色。状态图（`stateDiagram` /
  `stateDiagram-v2`）在 `.mmd` 与 Markdown 围栏中均支持关键字、伪状态、
  箭头与冒号、状态标签、注释和数字着色；带 YAML 配置块时同样生效。
- **补全与悬浮提示** —— 图类型模板、关键字、箭头，以及从当前图解析出的
  符号（节点、参与者、类、实体、状态、任务、切片等，支持按别名查找）；
  悬浮符号可查看定义行。在 mermaid 代码（笔记或 `.mmd`）中按
  `Tab` / `Enter` / `Space` / `:` 可弹出补全，候选按整词前缀、单词前缀与
  子串排序。除常规关键字外，还支持：
  - `classDef` / `style` / `linkStyle` 中补全样式属性、颜色值与取色器，
    选色后继续补全下一个属性；`themeVariables` 的颜色值同样提供色块与取色器；
  - 箭头、`note`、`activate` / `deactivate` 后补全当前图中的目标符号；
    状态图/时序图的多行 `note` 选项继续保留；
  - `direction` 后补全方向并显示具体方向说明；`%%{init: ...}%%` 指令内
    支持主题与配置键值补全。
  所有补全窗（打字、按键触发、配置块）统一为单行样式：插入文本在左、
  友好名称右对齐、类型说明在最右。笔记中关闭「Markdown 内补全」会同时
  关闭上述浮层与配置块补全，`.mmd` 原生补全不受影响。
- **配置块（frontmatter）** —— 支持 mermaid 的 `--- ... ---` YAML 配置块
  （`title`、`config.theme` 等），块内高亮；图类型识别与「更改图类型」命令
  会跳过该块（切换类型时保留配置）。首行输入 `---` 可直接补出完整配置块；
  块内按键层级补全（`config:` → `theme` / `themeVariables` / …，并覆盖各图
  类型的子配置与主题变量），
  且 `key:` 后立即弹出值候选（`theme:` → `default` / `forest` / `dark` /
  `neutral` / `base`，`look:` → `classic` / `handDrawn`，
  `layout:` → `dagre` / `elk`）。补全项为单行：插入文本与右侧的
  友好名称，类型说明在最右（如 `title:` · 标题 · 配置项）。在块内行上按 `Tab` 会先缩进、再弹出
  键/值候选（方向键 + 回车或鼠标选择）；
  以 `#` 开头的值会被 YAML 当作注释，必须加引号——未加引号时会给出警告。
  注意：mermaid 仅在 `theme: base` 时应用
  `themeVariables`，与其他主题同时使用会得到警告；Obsidian 渲染会忽略
  配置块中的 theme（编辑器给出 info 提示），可在设置中将「图表主题来源」
  切换到图内 frontmatter，让 .mmd 预览与嵌入按图内主题渲染。
  sequence 图的箭头颜色用 `signalColor`、生命线用 `actorLineColor`
  （`lineColor` 不影响它们）。
- **语法诊断** —— 利用 Obsidian 内置的 Mermaid 解析器，在出错行显示
  红色波浪线与错误信息（`.mmd` 与 Markdown 代码块均支持）。
- **导出** —— 将当前图导出为 SVG 或 2 倍 PNG，保存在源文件旁。
- **复制图表** —— Markdown 实时预览的图表面板与 `.mmd` 分屏预览左上角、全屏操作栏
  新增复制控件：主按钮沿用上次格式（首次为 PNG 2×），下拉菜单可切换 PNG / SVG，
  均带白色背景并直接复制到剪贴板，不打开导出弹窗。
- **颜色选择器** —— 在 mermaid 代码块内（笔记或 `.mmd`）输入 `#` 会打开同一个
  色块菜单：draw.io 快速样式、「更多颜色…」进入完整色板、「手动输入 #」；
  输入 `rgb` / `rgba` 后紧跟 `(` 时插入括号并弹出同一菜单（自动补右括号）。
  插入匹配上下文：`rect` 行或 `rgb(` / `rgba(` 内写 `rgb(r, g, b)` /
  `rgba(r, g, b, 1)`，其余位置写 hex。为新建的 `rect` 选择颜色后，会自动
  补出空内容行和同缩进的 `end` 闭合。色板支持输入 hex、`rgb()`/`rgba()`
  或裸分量；也可用 `.mmd` 工具栏按钮或「插入 Mermaid 颜色」命令。
- **嵌入** —— 笔记中 `![[diagram.mmd]]` 在实时预览与阅读视图中渲染为图，
  图文件修改后自动刷新。
- **全屏查看** —— 鼠标悬浮 Markdown 笔记中渲染好的 Mermaid 图或 `![[diagram.mmd]]`
  嵌入图时，右上角出现全屏按钮；全屏浮层使用深色遮罩，支持手型拖动平移、以
  指针为锚点的滚轮缩放（50%–400%，按缩放后的实际尺寸重绘矢量 SVG，浅色图自动加白底，
  放大始终无损清晰）、复制按钮（PNG / SVG）、下载按钮（经导出弹窗保存 SVG / PNG）、重置视图（按钮、双击或 `0`）
  以及快捷键（`+`、`-`、`Esc`）。
- **更新内容** —— 插件更新并加载新版本后，会显示一次更新成功提示；点击提示中的
  「查看更新内容」时才从 GitHub 读取公开的 Release 说明。设置页的
  「关于」也提供随时查看的入口，最多展示最近 5 个正式版本的双语说明。
  首次安装不会自动弹出更新提示。
- **设置页双语** —— 设置界面跟随 Obsidian 界面语言（简体中文 / English）。
- **命令**
  - `Insert Mermaid diagram`：选择图类型并插入模板。
  - `New Mermaid file`：在当前笔记旁新建 `.mmd` 文件。
  - `Change Mermaid diagram type at cursor`：更改光标处代码块的图类型。
  - `Insert Mermaid color`：选择颜色并把十六进制值插入光标处
    （Mermaid 代码块内）。

## 安装

### 社区插件市场

上架审核通过后：**设置 → 第三方插件 → 浏览**，搜索 **Mermaid Scribe** 安装即可。

### 手动安装

1. 下载或构建 `main.js`、`manifest.json`、`styles.css` 三个文件。
2. 放入 `<Vault>/.obsidian/plugins/mermaid-scribe/`。
3. 在「设置 → 第三方插件」中启用 **Mermaid Scribe**。

### BRAT 安装

在 [BRAT](https://github.com/TfTHacker/obsidian42-brat) 中添加仓库：
`Kulei007/obsidian-mermaid-scribe`，然后在 BRAT 选择版本安装
（预发布版本亦可选择）。

## 设置

| 设置项 | 默认值 | 说明 |
|---|---|---|
| 接管 `.mmd` / `.mermaid` 文件 | 开 | 用分栏编辑器打开这些文件；如由其他插件接管可关闭 |
| 预览防抖 | 250ms | 停止输入后延迟多久重新渲染预览 |
| 默认图类型 | `flowchart TD` | 新建文件与插入弹窗的默认选项 |
| 图表主题来源 | 跟随 Obsidian | 选「使用图内 frontmatter」时，.mmd 预览与嵌入按配置块中的 theme 渲染（实验性）；笔记内代码块始终跟随 Obsidian |
| 渲染对齐 | 左对齐 | Markdown 代码块与 `![[x.mmd]]` 嵌入中渲染图的对齐方式；`.mmd` 分栏预览始终自适应居中。修改后即时生效 |
| Markdown 内高亮 | 开 | 控制笔记中 mermaid 代码块高亮 |
| Markdown 内补全 | 开 | 控制笔记中 mermaid 代码块补全 |
| 语法诊断 | — | 显示 Obsidian 内置 Mermaid 解析器是否可用 |
| 更新内容 | — | 「关于」中的按钮；点击后从 GitHub 查看最近最多 5 个正式版本的说明 |

设置界面跟随 Obsidian 界面语言（简体中文 / English），随应用语言自动切换。
「更新内容」是只读入口，不会自动检查或安装插件更新；只有点击按钮后才联网。

## 与其他 Mermaid 插件共存

同一时间只应有一个插件接管 `.mmd` / `.mermaid` 扩展名。

- 若安装了 *Mermaid View*（或类似插件），请在本插件与对方之间**只保留一处**接管。
- 交还扩展名：关闭本插件的「接管 .mmd 与 .mermaid 文件」并重载插件，
  对方插件即可重新接管；若仍无反应，请重启 Obsidian。
- 本插件接管时，嵌入（`![[diagram.mmd]]`）与语法诊断不受接管开关影响，
  始终可用。

## 兼容性

- 渲染复用 Obsidian 内置 Mermaid，不打包 Mermaid 副本，
  预览效果与主题跟随 Obsidian 自身渲染。
- `![[diagram.mmd]]` 嵌入在实时预览与阅读视图中均可渲染，
  修改图文件后嵌入会自动刷新。
- 语法诊断依赖 Obsidian 向插件暴露的 `window.mermaid`。若未来版本移除该接口，
  诊断会自动降级为仅显示预览错误。
- 插件把 Obsidian 暴露给插件的 Mermaid（`window.mermaid`）用于诊断、导出与
  可选的图内主题渲染，并用 Obsidian 的嵌入注册机制渲染 `![[diagram.mmd]]`。
  这些调用全部带特性探测与降级：嵌入回退到阅读视图后处理器，
  诊断/导出/主题来源回退到 Obsidian 默认渲染；除下文「网络与隐私」所述的
  主动点击查看更新说明外，不会把任何数据传出 Vault。
- 仅桌面端：上述平台接口未在移动端验证，因此标记 `isDesktopOnly`。

## 网络与隐私

- 插件不会在后台轮询，也不会自动检查版本。只有用户点击「查看更新内容」时，
  才通过 Obsidian 的 `requestUrl` 请求 GitHub 公开的
  `api.github.com/repos/Kulei007/obsidian-mermaid-scribe/releases` 接口。
- 请求只用于读取该插件的公开 Release 标题、正文和链接；不会发送笔记、Vault
  内容、设置或用户标识，也不需要 GitHub Token。
- 获取到的正文仅用于当前弹窗渲染。成功结果只在内存中短暂缓存（约 5 分钟），
  不会写入 `data.json` 或 Vault；仅有用于一次性更新提示的「上次已见版本」
  标记会保存到插件数据（该文件同时保存你的插件设置）。
- 请求失败、超时或响应无效时会显示降级提示，并提供前往 GitHub 的链接。
- 插件自身的更新仍由 Obsidian 或 BRAT 管理；本功能只负责查看更新说明。
- 复制图表功能仅在用户点击复制或选择格式时向系统剪贴板写入图表内容（PNG 或 SVG），
  不会读取或上传剪贴板中的其他内容。

## 致谢与第三方许可

- [codemirror-lang-mermaid](https://github.com/inspirnathan/codemirror-lang-mermaid)
  （MIT，© Nathan Vaughn）—— `.mmd` 编辑器的 Mermaid 语言支持，
  已打包进 `main.js`。
- [CodeMirror 6](https://codemirror.net/)（MIT）—— 编辑器框架，
  由 Obsidian 运行时提供（未打包）。
- [Mermaid](https://mermaid.js.org/)（MIT）—— 渲染与解析，
  由 Obsidian 运行时提供（未打包）。
- [Obsidian Sample Plugin](https://github.com/obsidianmd/obsidian-sample-plugin)
  （ISC，© Dynalist Inc.）—— 本项目构建脚手架的来源。

完整许可文本见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 开发

```bash
npm install
npm run dev        # 监听构建
npm run build      # 类型检查 + 生产构建（main.js）
npm run typecheck
```

CodeMirror 6 相关包由 Obsidian 运行时提供（esbuild external），
仅 `codemirror-lang-mermaid` 会被打包。

## 许可证

[MIT](LICENSE)
