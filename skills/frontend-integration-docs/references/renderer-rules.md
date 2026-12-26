# 脚本持有的渲染规则

本页供渲染器维护者阅读。业务作者只写内容、节点/连线及内嵌契约，使用固定 `flowchart LR` 首行，再运行一次严格构建；无需读取这些数值或在原稿中重述规则。

## 责任边界

| 层 | 负责内容 |
| --- | --- |
| Agent / Markdown | 业务事实、节点语义、条件、API operationId、契约及来源 |
| `scripts/lib/flow.mjs` | 受限语法、引用和并行约束；LR / TD / TB 输入归一化 |
| `scripts/lib/flow-rules.mjs` | 固定横向、文字测量与换行策略、节点几何、间距、并行组、连线和视口规则 |
| `scripts/lib/flow-renderer.mjs` | 按统一规则计算布局并生成自定义 SVG，含接口状态角标、循环/回流边和图例，不丢弃自循环 |
| `scripts/lib/annotations.mjs` | 构建源稿身份、内容指纹、标题块/接口定位和默认复制提示词规则 |
| `assets/renderer/components/runtime-annotations.js` | 本地标注状态、编辑/汇总、复制设置校验和一次性 Markdown 占位替换 |
| `scripts/lib/status-rules.mjs` | 联调状态（复用 / 新增 / 改造 / 待确认）的取值、标签与提示，流程图、接口目录和弹窗共用 |
| `scripts/lib/lint.mjs` | 质量门禁：状态必填、中文说明、流程覆盖；由 CLI 在解析通过后调用，警告在严格模式下升级为错误 |
| `scripts/lib/theme-rules.mjs` | 默认系统主题、允许模式、系统媒体查询及显式偏好存储 |
| `assets/renderer/` | 设计令牌、页面布局、弹窗及系统主题实时响应 |

调整视觉实现时修改脚本与设计令牌，不增加要求 Agent 选择方向、主题、坐标或尺寸的步骤。最终 SVG 仍由本 Skill 自绘，不改用 Mermaid 默认视觉。

## 横向 Flow 规则

`FLOW_RULES` 是实现的集中来源，数值单位为 CSS/SVG 像素，另有说明的缩放比例与换行单位除外。以下是当前规则摘要；修改实现后同步本表，而不是让 Markdown 覆盖数值。

| 规则路径 | 当前值或含义 |
| --- | --- |
| `direction`（注入 Dagre 的 `rankdir`） | 固定 `LR`；旧 TD / TB 静默归一，不改原稿 |
| `layout.nodesep`、`layout.ranksep` | 32、56 |
| `layout.marginx`、`layout.marginy` | 均为 24 |
| `text.fontSize` | label 12、path 10、badge 11、edge 11、group 12 |
| `text.lineHeight` | 20 |
| `text.wrapUnits` | 按节点类型集中配置，文字先分行再决定节点体量 |
| `text.preserveExplicitLineBreaks` | 保留显式换行 |
| `text.shrinkTextToFit` | `false`，不用无限缩字适配屏幕 |
| `nodes.api.width` | 228 |
| `nodes.business.width`、`nodes.error.width` | 均为 192 |
| `nodes.parallel.width` | 184 |
| `nodes.loop.width`、`nodes.loop.minimumHeight` | 192、94 |
| `nodes.repeatable.extraHeight` | 循环 API 在原尺寸上增加 24，用于独立的循环调用标识 |
| `edges.loop` | 主布局只包含前进边，回流/自循环独立走外侧通道；顶部预留 16，通道间距 40，列侧间距 24 |
| `groups.layout` | `atomic-unordered-set`，并行组作为整体参与主图布局 |
| `groups.memberOrder` | 源码顺序仅用于展示，不表示业务执行顺序 |
| `groups.maximumColumns`、`groups.rowGap` | 最多两列，行间距 20；组内无箭头 |
| `viewport.automaticFit`、`viewport.overflow` | 不默认压缩整图，超宽内容局部滚动 |
| `viewport.naturalWidthPolicy` | `preserve-complete-layout`，保留完整布局宽度 |
| `viewport.zoom` | 范围 0.15–3、步进倍率 1.2，适应宽度最大比例为 1 |

节点文字与路径保留完整内容。终点、菱形和 API 等形状按各自规则容纳文本；并行成员仅在容器内排版，主流程连接容器 ID，不为内部成员建立顺序或箭头。

## 源稿定位与读者标注

CLI 记录实际输入 Markdown 路径，`document.mjs` 保留标题锚点/行号，`openapi.mjs` 使用 YAML AST 的源范围记录操作定义位置（包括分片和路径引用）。`annotations.mjs` 生成源稿 SHA-256、按源稿身份/版本隔离的文档键、标题块和接口定位清单；这些派生信息不加入原始 API 契约。

运行时标注复用 `openDialog()`、焦点/滚动恢复和 `copyText()` 降级。提示词模板的三个占位符只进行一次白名单替换，不执行表达式；短片段和完整原稿使用安全长度的代码围栏，标注原文不截断。标注存储不可用时保留内存数据并明确提示，不假装持久化成功。

`annotations.css` 维护吸顶栏及其锚点偏移，栏高由 ResizeObserver 测量；弹窗正文允许原生滚动，最外层才阻止向背景传播。维护测试需真实发送 wheel/触摸手势，不以设置 scrollTop 代替可滚动性验证。这些能力不增加普通作者的模型自检或页面验收步骤。

## 默认系统主题

`THEME_RULES` 指定 `defaultMode: system`，允许 `system`、`light`、`dark`，媒体查询为 `(prefers-color-scheme: dark)`。首次显示和系统模式下的后续变化都采用浏览器 `matchMedia` 结果；系统明暗变化不需要重新构建。

读者明确选择模式后，才写入 `frontend-integration-docs-theme-v2`；系统模式继续跟随系统，浅色或深色选择覆盖系统。忽略旧版主题存储项，以免旧版默认值被误当成手动选择。存储不可用时仍可显示和切换，不要求服务端或网络。Agent 不写主题 frontmatter，也不在普通工作流中设置模式。

## 参考来源与实际采用范围

参考项目为 `QingYunA/answer-me-with-html`。下表行号对应 2026-10-28 只读检查的本机已安装快照，文件位于 `~/.codex/skills/answer-me-with-html/`；上游更新后行号可能变化。

| 参考文件与行号 | 结构原则 | 本 Skill 的应用 |
| --- | --- | --- |
| `SKILL.md:20` | 模型只写内容，CLI 负责布局、颜色、暗色模式与坐标 | Agent 不选择视觉策略，脚本统一渲染 |
| `scripts/am.mjs:7138-7151`，捆绑源 `src/components/flow.js` 的 `nodeSize` | 先 wrap/measure，再计算节点尺寸 | 文字测量与几何规则集中于 Flow 实现 |
| `scripts/am.mjs:7155-7198`，同源 `runLayout` | 布局器统一处理节点/层级间距、边标签尺寸和组 | 并行组整体布局、集中间距与边规则 |
| `scripts/am.mjs:8759-8767`，捆绑源 `src/themes/index.js` 的 `tokenCss` | 明暗 token 集中，系统媒体查询驱动默认模式 | 统一主题令牌，加本 Skill 自有的实时系统模式与显式偏好策略 |
| `scripts/am.mjs:9606-9634`，捆绑源 `src/render.js` 的 `renderDoc` | 解析、组件渲染、模板与最终 shell 组成统一流水线 | 一个 build 命令完成校验与单 HTML 构建 |

以上只借鉴结构原则，本 Skill 保留自己的解析器、Flow AST、OpenAPI 目录和弹窗实现，没有复制或调用参考项目的渲染代码。参考项目的方向/模板选择、输出管理及其他使用步骤不属于本 Skill 的普通 Agent 工作流。
