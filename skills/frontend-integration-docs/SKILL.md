---
name: frontend-integration-docs
description: Create or update frontend-backend integration guides from real API contracts, with Markdown and validated offline HTML. Use for integration documentation, not general websites or standalone acceptance reports.
---

# Frontend Integration Docs

依据真实项目证据编写前端联调 Markdown，再由脚本生成离线单 HTML。Agent 负责业务内容与契约；脚本负责校验、渲染、布局和主题。普通生成只运行构建命令，不安排模型自检、二次审查或人工页面验收，不手写 HTML、CSS、JavaScript 或图坐标。本 Skill 可用于任意项目；先遵循当前项目自己的规则与文档保存约定，不假定存在 `AGENT.MD`、GVA 或特定仓库目录。使用已安装 Skill 自带的脚本与资源，不依赖项目级 Skill 或其运行快照。

## 六条铁律

1. **功能流程驱动**：先列功能，再画每个功能的流程，最后为流程里出现的接口补契约。不要先搬 Swagger 再补流程。
2. **一个功能一套产物**：一张流程图，加一张「步骤 → 前端动作 → 接口 → 失败分支」表。流程图里的每个接口节点绑定 `operationId`。
3. **标注接口状态**：每个接口写 `x-integration-status`，取值 `reuse` 复用已有、`new` 新增、`changed` 改造、`pending` 待确认。流程图、目录和弹窗自动用线型加角标呈现。
4. **说明必须是中文**：接口 `summary`、`description`、参数、响应、Schema 字段说明都要含中文；字段名与路径保持英文。禁止只放一个 Schema 不写说明。
5. **接口不遗漏**：功能实际调用的每个接口都要出现在流程里；确实不画的，用 `x-flow-exempt: 中文原因` 声明。
6. **不补造**：没有证据的契约写进待确认，不编字段、错误码或权限；写文档不授权修改接口、运行 `make doc` 或发布。

## 使用链路

| 阶段 | 做什么 | 读取 |
| --- | --- | --- |
| 1 圈定功能 | 确定页面或功能、角色与范围，列出功能清单 | [编写规则](references/authoring-rules.md) |
| 2 提取证据 | 沿路由、Handler、Service、DTO、前端调用点提取参与接口、行为与来源，判定复用、新增或改造 | 同上 |
| 3 写流程 | 先写步骤表，再按步骤表画流程图；可重复执行的业务或 API 节点使用双层方括号，如 `A[["API: operationId"]]` | [流程规范](references/flow-spec.md) |
| 4 补契约 | 在唯一的「接口说明」章节嵌入 OpenAPI，填写中文说明、状态、示例与业务错误 | [API 规范](references/api-spec.md) |
| 5 构建交付 | 运行下方命令；成功即交付，失败则按脚本诊断修正后重跑 | 下方命令 |

章节骨架见 [Markdown 规范](references/markdown-spec.md)，从 [模板](assets/templates/integration.md) 开始并替换全部演示数据。「验收标准」是写给前端和测试的文档内容，不是要求 Agent 执行验收。

## 唯一构建命令

需要 Node.js 20+ 和 npm。将 `<skill>` 替换为本 Skill 的绝对路径：

```bash
node "<skill>/scripts/build.mjs" /absolute/path/integration.md -o /absolute/path/integration.html --strict
```

- **成功（退出码 0）**：脚本已完成其支持的校验、HTML 渲染与文件写入，直接交付 Markdown 和 HTML；不再逐项核对统计、不重读原稿做自评。
- **失败（非零退出码）**：读取脚本输出的文件、行号、错误码和修正提示，修改原稿后重跑同一命令。不得绕过缺失接口、引用错误、缺中文或未标注状态。
- 普通生成不另跑 `validate`、`test`、`check`，不启动服务、不调用浏览器、不打开 HTML、不截图或安排另一模型审查。渲染器质量由其维护测试脚本保障，不转嫁为每篇文档的人工检查。

通过 `npx skills` 安装后直接运行上方脚本。首次构建按锁文件在用户缓存中准备运行依赖，需要 npm 网络访问或本地 npm 缓存。不要向安装目录写入依赖或生成物，以免影响 `npx skills check` 和更新。

## 交付

交付文件位置，简要转述脚本结果，并注明原稿已有的待确认事项。接口数、流程覆盖、状态分布等直接引用脚本输出，不由模型重新计算或判定。构建成功不代表真实业务联调或生产验收通过。

只有明确维护 Skill 渲染器或测试代码时，才读取 [README](README.md) 的维护章节及 `ui-spec.md`、`renderer-rules.md`；普通文档作者无需加载它们。

阅读页自动提供标题块与接口标注、固定顶部「复制标注」和可配置的 Markdown 反馈提示词。源稿路径、指纹、锚点与行号由构建器记录；作者无需为标注添加字段或编写定位信息，也不需要打开页面添加标注才能交付。标注仅属于读者本地反馈，不改写原始 Markdown/OpenAPI。
