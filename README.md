# Agent Skills

这个仓库按 `skills/<名称>/SKILL.md` 存放可独立安装的 Skill。

| Skill | 用途 |
| --- | --- |
| [frontend-integration-docs](skills/frontend-integration-docs/README.md) | 把真实接口契约、业务流程和前端接入说明构建为一份可离线阅读的 HTML，支持字段搜索、示例切换和本地标注。 |

## 发现和安装

需要 Node.js 20+、npm 和 Git。使用有仓库读取权限的 GitHub 账号。在目标项目目录执行以下命令。

1. 查看仓库提供的 Skill。

   ```bash
   npx skills add Ryn-Mic/skills --list
   ```

2. 选择项目级或全局安装。下面的命令把 Skill 安装到当前项目，供 Codex 使用。

   ```bash
   npx skills add Ryn-Mic/skills --skill frontend-integration-docs --agent codex --project
   ```

   全局安装时把 `--project` 换成 `--global`。如果本机已经用软链接直接加载这个仓库的源码，请通过 Git 维护源码，避免在同一位置重复安装。

3. 在 Codex 中输入 `$frontend-integration-docs`，说明目标功能、契约来源和输出位置。

## 验证构建

项目级安装后，可以用随附的演示原稿生成页面。首次构建会将锁定的运行依赖安装到用户缓存，需能访问 npm 或已有相应的 npm 缓存。输出文件应保存在 Skill 安装目录之外。

```bash
skill=.agents/skills/frontend-integration-docs
node "$skill/scripts/build.mjs" "$skill/examples/provider-growth.md" -o ./provider-growth.html --strict
```

示例数据仅用于演示。生成的 HTML 包含原稿、契约和原稿路径，对外分享前请核对内容。

## 管理项目安装

| 操作 | 命令 |
| --- | --- |
| 列出已安装项 | `npx skills list --project` |
| 检查更新 | `npx skills check frontend-integration-docs --project` |
| 更新指定 Skill | `npx skills update frontend-integration-docs --project` |
| 从项目锁文件恢复 | `npx skills install` |
| 移除指定 Skill | `npx skills remove frontend-integration-docs --project --agent codex` |

项目级安装会生成 `skills-lock.json`，可随目标项目提交。全局安装的查看、检查和更新使用 `--global`。

## 添加新 Skill

在 `skills/` 中创建独立目录。入口文件 `SKILL.md` 的 YAML 头部应包含与目录一致的 `name` 和清楚说明使用场景的 `description`。将脚本、资源和参考资料放在同一目录内。在仓库根目录运行 `npx skills add . --list` 检查发现结果。
