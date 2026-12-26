# Agent Skills

这个仓库按 `skills/<名称>/SKILL.md` 存放可独立安装的 Skill。

| Skill | 用途 |
| --- | --- |
| [frontend-integration-docs](skills/frontend-integration-docs/README.md) | 把真实接口契约、业务流程和前端接入说明构建为一份可离线阅读的 HTML，支持字段搜索、示例切换和本地标注。 |

## 安装

仓库公开，无需登录 GitHub。请先安装 Node.js 20+、npm 和 Git。

### 在终端选择工具

1. 在目标项目根目录运行以下命令。

   ```bash
   npx skills add Ryn-Mic/skills --skill frontend-integration-docs --project
   ```

2. 在工具列表中用方向键移动，按空格勾选一个或多个工具，按回车确认。
3. 选择安装方式并确认。推荐使用软链接（Symlink）共享一份文件，环境不支持软链接时选复制（Copy）。

需要在多个项目中使用时，将 `--project` 换成 `--global`。若已用软链接直接加载本仓库的源码，请通过 Git 更新，避免在同一位置重复安装。

### 直接指定工具

在编程助手内运行命令时，CLI 可能自动选择当前工具。用 `--agent` 可以明确指定目标，多个名称用空格分隔。下面的命令任选一条。

**当前项目 · Claude Code**

```bash
npx skills add Ryn-Mic/skills --skill frontend-integration-docs --project --agent claude-code
```

**当前项目 · Cursor、Codex 和 Gemini CLI**

```bash
npx skills add Ryn-Mic/skills --skill frontend-integration-docs --project --agent cursor codex gemini-cli
```

**全局安装 · Claude Code 和 Cursor**

```bash
npx skills add Ryn-Mic/skills --skill frontend-integration-docs --global --agent claude-code cursor
```

**当前项目 · 所有受支持的工具**

这会创建多个工具目录。保留星号外的引号，防止终端将它展开为文件名。

```bash
npx skills add Ryn-Mic/skills --skill frontend-integration-docs --project --agent '*'
```

### 常用工具名称

| 工具 | `--agent` 参数 |
| --- | --- |
| Claude Code | `claude-code` |
| Codex | `codex` |
| Cursor | `cursor` |
| Gemini CLI | `gemini-cli` |
| GitHub Copilot | `github-copilot` |
| Grok Build | `grok` |
| OpenCode | `opencode` |
| Pi | `pi` |
| Trae | `trae` |

[查看 CLI 支持的完整工具列表](https://github.com/vercel-labs/skills/blob/main/docs/agents.md)

## 使用与验证

在所选工具中指定 `frontend-integration-docs`，说明功能、契约来源和输出位置。

> 使用 frontend-integration-docs，根据订单查询接口的路由和请求、响应模型，生成前端联调文档，输出到 docs/order-query.md 和 docs/order-query.html。

也可以用演示原稿验证安装。

1. 运行 `npx skills list --project` 查看安装路径。全局安装用 `npx skills list --global`。
2. 将下方的 `skill` 设为列表显示的路径。仅安装到 Claude Code 时，项目路径通常为 `.claude/skills/frontend-integration-docs`。

   ```bash
   skill=.agents/skills/frontend-integration-docs
   node "$skill/scripts/build.mjs" "$skill/examples/provider-growth.md" -o ./provider-growth.html --strict
   ```

3. 看到「构建成功」后，打开当前目录的 `provider-growth.html`。

首次构建会将锁定的运行依赖安装到用户缓存，需要能访问 npm 或已有相应缓存。请把输出文件放在 Skill 安装目录外。HTML 包含原稿、契约和原稿路径，分享前请核对内容。

## 管理安装

| 操作 | 命令 |
| --- | --- |
| 查看仓库可用的 Skill | `npx skills add Ryn-Mic/skills --list` |
| 检查项目更新 | `npx skills check frontend-integration-docs --project` |
| 更新项目中的 Skill | `npx skills update frontend-integration-docs --project` |
| 从项目锁文件恢复 | `npx skills install` |
| 从项目移除该 Skill | `npx skills remove frontend-integration-docs --project` |

项目级安装会生成 `skills-lock.json`，可随目标项目提交。检查、更新或移除全局安装时，把 `--project` 换成 `--global`。

## 添加新 Skill

在 `skills/` 中创建独立目录。入口文件 `SKILL.md` 的 YAML 头部应包含与目录一致的 `name` 和清楚说明使用场景的 `description`。将脚本、资源和参考资料放在同一目录内。在仓库根目录运行 `npx skills add . --list` 检查发现结果。
