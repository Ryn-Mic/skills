# 内嵌 API 契约规范

## 来源顺序

优先提取项目已生成的 OpenAPI JSON/YAML，其次 Swagger，然后检查路由、Handler、DTO、Schema 和响应结构，最后参考已有文档。复制现有准确字段，禁止按接口名猜测路径、Method、类型、错误、权限或响应包装。

## 范围

只保留各功能「步骤表」里出现的接口，以及它们传递依赖的 Schema、参数、响应、requestBodies、安全方案等 components。不要复制整个项目的无关接口。

全篇只有一个「接口说明」章节，放一个 `openapi` 围栏；渲染器据此生成统一目录，默认折叠，流程图的 API 节点直接打开接口弹窗。

## 每个接口的必填项

以下是原稿填写要求，已实现的格式、引用、状态、中文说明与流程覆盖检查由构建器执行，严格模式下出现相应诊断即失败。作者不另外执行模型自检或页面验收；失败时直接根据命令行的文件、行号与错误码修正。

| 位置 | 要求 | 检查代码 |
| --- | --- | --- |
| `operationId` | 稳定、唯一、非空 | `OPERATION_ID` |
| `x-integration-status` | `reuse` / `new` / `changed` / `pending` 之一 | `API_STATUS_MISSING`、`API_STATUS_INVALID` |
| `summary`、`description` | 中文；description 写「做什么、何时调用、前端注意」 | `API_LANGUAGE` |
| `parameters[].description` | 中文，说明含义与取值来源 | `API_LANGUAGE` |
| `responses.<状态码>.description` | 中文 | `API_LANGUAGE` |
| Schema 字段 `description` | 中文；字段名保持英文 | `SCHEMA_LANGUAGE` |
| 流程覆盖 | operationId 出现在某个流程图的 API 节点，或写 `x-flow-exempt: <中文原因>` | `API_NOT_IN_FLOW`、`API_EXEMPT_REASON` |

`x-flow-exempt` 只用于确实不适合画进流程的辅助接口，必须写明中文原因；不要用它批量规避覆盖检查。

```openapi
openapi: 3.1.0
info:
  title: 演示契约
  version: '1.0'
paths:
  /example/items/{id}:
    get:
      operationId: getExampleItem
      summary: 获取演示条目
      description: |
        读取单个条目，用于详情页首屏渲染。
        进入详情页时调用一次；编辑成功后再次调用以刷新。
        前端使用返回的 version 作为下次提交的版本号。
      x-integration-status: reuse
      x-source: 'demo: 示例来源'
      parameters:
        - name: id
          in: path
          required: true
          description: 条目标识，来自列表页路由参数。
          schema:
            type: string
      responses:
        '200':
          description: 读取成功
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ExampleItem'
components:
  schemas:
    ExampleItem:
      type: object
      required: [id]
      properties:
        id:
          type: string
          description: 条目标识。
```

以上是演示语法，不是任何项目的真实契约。

## 引用与 Schema

`$ref` 仅允许同一文档内的 JSON Pointer，例如 `#/components/schemas/ExampleItem`。外部文件或 URL 引用必须在编写阶段复制目标并改为本地引用；最终 HTML 不联网解析，无法解析的引用使校验失败。

保留对象、数组、嵌套 properties、required、nullable、enum、format、default、examples、最小最大值、长度、pattern、additionalProperties 和 `oneOf` / `anyOf` / `allOf`。循环引用不无限展开，查看器显示引用边界，原始 JSON 保留 `$ref`；同名冲突定义不能静默覆盖。

## Swagger 2 输入

可直接嵌入项目已有的 Swagger 2 片段（`swagger: '2.0'`、`paths`、`definitions`、`parameters`、`responses`）。构建器会归一化 body 参数与 response.schema 供统一界面展示，原始文档保持不变；不要凭转换结果增加原契约中没有的信息。遇到未覆盖的扩展，先记录影响，已确认的说明补充到 description 并用 `x-source` 标注来源。

## 示例与业务错误

请求 / 响应示例优先复制项目已有、已脱敏的数据，保留契约规定的字段、取值与包装结构；认证信息只写占位值。请求示例写入 `requestBody.content.<media-type>.example/examples`，响应示例写入 `responses.<status>.content.<media-type>.example/examples`。这些是编写要求，不追加生成后的模型复查环节。

业务错误来自真实代码，或经来源确认后整理为：

```yaml
x-business-errors:
  - code: ITEM_VERSION_CONFLICT
    httpStatus: 409
    message: 条目版本已更新
    frontend: 重新获取最新数据后让用户确认，不自动重放修改。
```

上述错误为演示。真实文档须用项目实际错误码，无法确认则放入待确认事项，不写成契约承诺。

## 保真与边界

- 保留项目原始契约的字段、required、nullable、枚举与约束；分析源码只能补充有证据的中文描述和 `x-source`，不能为方便展示新增运行时字段、错误码或必填项。
- 跨接口的权限、幂等和状态机行为放在业务章节，不在每个接口里复述。内部锁名称、数据库表细节、Redis key 不因源码可见就公开。
- 不要用 `openapi: ./swagger.json` 之类的文件路径代替契约；`x-source` 可记录仓库路径、符号或生成版本供追溯，但不能成为运行时依赖。
