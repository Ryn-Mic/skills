# Frontend Integration Docs

把真实项目的功能流程与接口契约写成 Markdown，由自带 Node.js 脚本生成完整离线单 HTML。支持循环流程、接口状态、认证标识、可滚动弹窗、吸顶操作栏和标注反馈能力；不依赖任何项目中的 `.agents/`、`.local/` 或专用包装入口。

## 使用入口

在目标项目目录安装，或将 `--project` 换成 `--global` 安装到用户目录。

```bash
npx skills add Ryn-Mic/skills --skill frontend-integration-docs --agent codex --project
```

在 Codex 中用 `$frontend-integration-docs` 指定此 Skill。其他工具可通过各自的技能目录使用。

[SKILL.md](SKILL.md) 是作者入口。先遵循当前项目自己的规则、输出路径和文档保存约定，不假定项目是 GVA 或存在 `AGENT.MD`。

## 普通生成：一个命令

需要 Node.js 20+ 和 npm。将 `<skill>` 替换为安装目录的绝对路径。

```bash
node "<skill>/scripts/build.mjs" /absolute/path/integration.md -o /absolute/path/integration.html --strict
```

项目级安装后可在项目根目录执行以下命令。

```bash
node .agents/skills/frontend-integration-docs/scripts/build.mjs /path/to/project/integration.md -o /path/to/project/integration.html --strict
```

- 以功能流程组织原稿，按各功能提取真实接口，使用 [模板](assets/templates/integration.md) 和对应 references；演示数据必须替换。
- 一次严格构建自动执行格式、引用与已支持的一致性检查，再完成渲染和文件写入。成功（退出码 0）即交付，不由模型重复核对统计或自评。
- 失败时直接根据文件、行号、错误码和提示修正原稿，重跑同一命令；不会覆盖上次成功的 HTML。
- 普通生成不另跑 validate、test、check，不启动服务、不打开页面、不截图验收，也不需要安装浏览器。构建统计直接引用脚本输出。
- 成功不代表真实业务接口或生产联调已经通过。

最终 HTML 内嵌原稿、契约、样式和交互脚本，读者可离线使用；复制原稿保留完整 Markdown，不混入标注或界面文本。

## 当前能力

| 能力 | 行为 |
| --- | --- |
| 功能流程驱动 | 每个功能有流程图、步骤表、前端状态、异常处理与业务验收标准；验收标准是文档内容，不是作者要执行的任务 |
| 接口状态 | 复用、新增、改造、待确认通过角标和线型区分，目录、流程和弹窗共用同一份契约 |
| 循环流程 | `A[["API: operationId"]]` 标记可重复调用，支持回流、自循环及普通循环业务节点，不推断自动重试安全性 |
| 构建门禁 | 中文说明、接口状态、已内嵌接口的流程覆盖、引用与结构问题直接输出脚本诊断 |
| 接口详情 | 同表查看参数来源与要求。响应优先显示成功状态，点状态码切换。标准业务错误可直达对应响应 |
| 字段与示例 | 在接口内搜索字段、复制路径、切换示例 JSON。点「详情」查看完整树或原始契约 |
| 阅读与弹窗 | 吸顶操作栏、右侧目录、原生滚轮/触屏滚动、背景锁定、嵌套返回、明暗主题和 JSON 树/原始视图 |
| 标注反馈 | 源稿标题块及接口可标注、编辑、删除、汇总定位，并一键复制带定位信息的 Markdown 修改请求 |

## 在接口弹窗里查字段

1. 点击流程图里的接口节点。
2. 选择「响应」，默认展示首个 2xx 响应。需要排查失败时，点对应的 HTTP 状态码。
3. 输入字段名或中文说明。点击结果旁的复制图标即可取得字段路径，如 `data.version`。

「示例 JSON」只在契约有内嵌示例时出现。切换示例会保留字段搜索条件。「复制 Schema」保留契约原有的 `$ref`，「复制 JSON」复制当前选中的示例。已生成的离线 HTML 需要从原稿重新构建才能使用新版弹窗。

## 标注与复制设置

标题或接口旁点击标注按钮，填写后保存；顶部「标注 N」可汇总定位，「复制标注 N」直接复制全部已保存标注。接口目录与详情弹窗共用标注，不因流程中重复调用而重复保存。

复制结果包含源稿位置、版本、SHA-256、标题路径或接口标识、行号、契约位置、原文短片段和标注。源稿位置由构建脚本从实际输入记录，不要求作者手填。默认不附完整原稿，可在「复制设置」中勾选。

固定提示词可编辑，必须保留以下占位符：

| 占位符 | 注入内容 |
| --- | --- |
| `{{source}}` | 源稿位置、文档版本、指纹及可选的完整原稿 |
| `{{locations}}` | 每条标注的位置、接口标识与原文片段 |
| `{{annotations}}` | 与定位编号对应的完整标注 |

模板只做单次纯文本替换，不执行表达式，缺失或未知占位符直接报错。剪贴板不可用时提供手动复制入口，不清空标注。

标注仅保存在当前浏览器，不联网、不写回 Markdown/HTML，也不随 HTML 自动传给别人。存储不可用时明确提示仅本次会话，关闭前复制备份；源稿版本变化后不静默迁移旧标注。

## 安装与渲染器维护

通过 `npx skills` 安装后直接构建。首次运行时，脚本按锁文件在 `$XDG_CACHE_HOME/frontend-integration-docs` 准备运行依赖，未设置时使用 `~/.cache/frontend-integration-docs`。它会运行 `npm ci --omit=dev --ignore-scripts --no-audit --no-fund`，需要 npm 网络访问或本地 npm 缓存。相同版本可重复使用缓存。原稿和输出文件不会放进依赖缓存。

请把生成的 HTML 放在安装目录之外。直接在受 `npx skills` 管理的安装目录运行 `npm ci` 会让依赖文件被识别为本地改动。

维护渲染器时，先克隆源码，在源码目录安装含开发工具的依赖。

```bash
npm --prefix /absolute/path/frontend-integration-docs ci --ignore-scripts --no-audit --no-fund
```

只有维护实现或测试代码时运行：

```bash
npm --prefix /absolute/path/frontend-integration-docs test
```

```bash
npm --prefix /absolute/path/frontend-integration-docs run check
```

`check` 自动执行示例校验、单元测试、严格构建和浏览器回归。浏览器测试默认使用本机 Chrome，可通过 `PLAYWRIGHT_CHANNEL=chromium` 选择已安装的 Playwright Chromium。回归由脚本断言，不安排模型打开页面或查看截图自行评分。

作者规范见 [编写规则](references/authoring-rules.md)、[Markdown](references/markdown-spec.md)、[API](references/api-spec.md)、[流程](references/flow-spec.md)；维护者再阅读 [UI](references/ui-spec.md) 和 [渲染规则](references/renderer-rules.md)。
