---
title: 服务商成长状态管理
version: '1.0'
module: provider-growth
description: 查看服务商成长详情，并在权限与版本校验下提交状态变更。
demo: true
---
# 服务商成长状态管理

> [!WARNING]
> **演示数据，非真实项目契约。** 本目录没有服务商业务后端，以下路径、字段、错误码和规则仅用于演示本 Skill 的写法，不可用于真实接入。

## 功能总览

本文演示两个功能：先查看详情，再修改状态。合计行按接口去重，`getProvider` 被两个功能共用。

| 功能 | 目标 | 接口数 | 复用 | 新增 | 改造 | 待确认 |
| --- | --- | --- | --- | --- | --- | --- |
| 查看成长详情 | 打开页面时读取状态、权限、版本、可选状态与变更历史 | 3 | 1 | 0 | 1 | 1 |
| 修改成长状态 | 在权限与版本校验下提交状态变更并处理冲突 | 2 | 1 | 1 | 0 | 0 |
| 合计（去重） | 两个功能涉及的全部接口 | 4 | 1 | 1 | 1 | 1 |

状态含义：复用是接口已存在且本次未改，新增是本次新建，改造是已存在但本次修改了请求或响应，待确认是证据不足。

## 前置条件与全局约定

本节的约定对两个功能都生效，具体功能内不再重复。

| 约定 | 内容 | 来源分类 |
| --- | --- | --- |
| 登录与服务商 ID | 用户已登录，页面已取得服务商 ID；本离线文档不调用接口，不保存认证信息 | 演示约定 |
| 响应外壳 | 成功为 `{ data, requestId }`，失败为 `{ code, message, requestId, details }`；错误提示优先按 `code` 映射，并向用户展示 `requestId` 便于排查 | 演示约定 |
| 编辑权限 | 以详情响应的 `permissions.canEditGrowthStatus` 决定是否展示编辑入口；服务端仍独立校验，不能用按钮状态代替授权 | 演示约定 |
| 版本号 | 每次提交携带最近一次详情返回的整数 `version`，客户端不自行增加 | 演示约定 |
| 重复提交 | 演示契约没有防重机制；超时后先读取最新状态，不直接重放 PATCH | 待确认 |

以上规则都是演示，真实接入时必须用项目证据逐条替换。

## 功能：查看成长详情

本功能在用户打开服务商成长页面时执行：读取当前状态、权限、版本与可选目标状态，用户展开时再读取变更历史。`getProvider` 与「修改成长状态」共用，这里读到的版本号就是下一个功能提交时要带的版本。

### 查看成长详情 · 业务流程

```mermaid
flowchart LR
S((开始))
GET["API: getProvider"]
RD{"详情读取成功？"}
EP["ERROR: 无权限，显示无权限状态"]
NF["ERROR: 服务商不存在，允许返回列表"]
CFG["API: getProviderConfig"]
subgraph CHECKS["并行业务处理 · 无先后顺序"]
P1{{"计算可选成长状态"}}
P2{{"整理状态展示文案"}}
end
HIS{"用户展开变更历史？"}
HIST["API: getGrowthHistory"]
SHOW["渲染详情页"]
F((结束))
S --> GET
GET --> RD
RD -->|无权限| EP
RD -->|不存在| NF
RD -->|成功| CFG
CFG --> CHECKS
CHECKS --> HIS
HIS -->|是| HIST
HIS -->|否| SHOW
HIST --> SHOW
SHOW --> F
EP --> F
NF --> F
```

按流程图逐步列出。没有接口的步骤也要写，接口列填「无」，状态列填「—」。

| 步骤 | 前端动作 | 接口 operationId | 状态 | 成功后 | 失败分支 |
| --- | --- | --- | --- | --- | --- |
| 1 | 进入页面，按服务商 ID 读取详情 | `getProvider` | 复用 | 取得状态、编辑权限、版本和可选目标状态 | 403 显示无权限；404 显示不存在并允许返回列表 |
| 2 | 读取状态配置，用于展示中文标签和备注长度上限 | `getProviderConfig` | 改造 | 得到各状态的中文标签与 `noteMaxLength`（本次新增的字段） | 读取失败时状态标签退回显示原值，不阻塞详情 |
| 3 | 本地计算可选状态并整理展示文案 | 无 | — | 生成状态下拉选项，两件事互不依赖 | 无 |
| 4 | 用户展开「变更历史」时读取历史列表 | `getGrowthHistory` | 待确认 | 展示最近的变更记录 | 只在历史区提示失败并提供重试，详情保持可用 |
| 5 | 渲染详情页 | 无 | — | 页面可交互 | 无 |

### 查看成长详情 · 前端状态

| 页面状态 | 行为 | 来源分类 |
| --- | --- | --- |
| 初次加载 | 禁用编辑入口与状态下拉，显示读取中提示 | 演示建议 |
| 详情已到达 | 用返回的状态、权限、版本和可选目标状态初始化页面，不使用本地缓存的旧值 | 演示约定 |
| 无编辑权限 | 隐藏或禁用编辑入口，并展示 `permissions.reason` 说明原因 | 演示约定 |
| 配置读取失败 | 状态标签退回显示原值，备注长度上限暂按 200 字符处理，不阻塞详情 | 演示建议 |
| 历史未展开 | 不请求历史接口 | 演示建议 |
| 历史读取失败 | 只在历史区显示重试入口，详情区保持可用 | 演示建议 |

### 查看成长详情 · 异常处理

| 场景 | HTTP / 业务码 | 前端处理 | 自动重试 |
| --- | --- | --- | --- |
| 无查看权限 | 403 / PROVIDER_FORBIDDEN | 结束加载，显示无权限状态，不继续读取配置 | 否 |
| 服务商不存在 | 404 / PROVIDER_NOT_FOUND | 显示不存在并允许返回列表 | 否 |
| 配置读取失败 | 待确认 | 用状态原值展示，不阻塞详情 | 否 |
| 历史读取失败 | 待确认 | 历史区显示重试入口，由用户手动重试 | 否 |
| 超时或断网 | 无可靠业务响应 | 保留已显示内容，提供手动重试 | 否 |

### 查看成长详情 · 验收标准

- 给定有查看权限的服务商，进入页面后只读取一次详情，页面显示返回的状态、版本和可选目标状态。
- 给定无查看权限的用户，页面显示无权限状态，不展示任何服务商数据，也不继续读取配置。
- 给定服务商不存在，页面提示不存在并提供返回列表入口。
- 给定配置读取失败，详情仍可查看，状态标签退回显示原值。
- 给定用户没有展开变更历史，页面不请求历史接口；展开后才读取一次，失败时只影响历史区。

## 功能：修改成长状态

本功能在用户确认修改成长状态时执行：先用 `getProvider` 取得最新权限与版本，再提交 `updateGrowthStatus`。提交必须带上刚读到的版本号；版本冲突时不自动覆盖，由用户在最新数据上重新确认。

### 修改成长状态 · 业务流程

```mermaid
flowchart LR
S((开始))
GET[["API: getProvider"]]
PERM{"具有修改权限？"}
EP["ERROR: 无修改权限，关闭编辑入口"]
FORM["选择目标状态并填写备注"]
CHK["本地校验目标状态与备注长度"]
PATCH["API: updateGrowthStatus"]
RES{"提交结果？"}
OK["用响应更新状态、版本与可选目标"]
EV["ERROR: 版本冲突，保留草稿并重新读取"]
ET["ERROR: 状态迁移不允许，刷新可选状态"]
EB["ERROR: 参数或权限错误，按业务码提示"]
NET["ERROR: 超时或断网，先读取确认再决定"]
RETRY{"用户确认后重新读取？"}
F((结束))
S --> GET
GET --> PERM
PERM -->|拒绝| EP
PERM -->|通过| FORM
FORM --> CHK
CHK --> PATCH
PATCH --> RES
RES -->|成功| OK
RES -->|409 版本冲突| EV
RES -->|422 不允许迁移| ET
RES -->|400 或 403| EB
RES -->|超时或断网| NET
OK --> F
EP --> F
EV --> RETRY
ET --> RETRY
EB --> F
NET --> RETRY
RETRY -->|确认，重新读取| GET
RETRY -->|取消| F
```

版本冲突、迁移不允许和超时后，用户可确认后回到第 1 步重新读取详情，也可取消。本图通过带条件的回流箭头表达循环读取；双层方括号表示这个 GET 可重复调用，不表示 PATCH 可以自动重放。

| 步骤 | 前端动作 | 接口 operationId | 状态 | 成功后 | 失败分支 |
| --- | --- | --- | --- | --- | --- |
| 1 | 用户点击修改，先读取最新详情 | `getProvider` | 复用 | 取得最新权限、版本和可选目标状态 | 403 / 404 与「查看成长详情」相同 |
| 2 | 判断是否具有修改权限 | 无 | — | 有权限则打开表单 | 无权限则关闭编辑入口并展示原因 |
| 3 | 用户选择目标状态并填写备注 | 无 | — | 目标状态只来自 `allowedTransitions` | 无 |
| 4 | 本地校验目标状态与备注长度 | 无 | — | 校验通过才允许提交 | 在字段旁提示，不发请求 |
| 5 | 提交状态变更，携带目标状态、版本和备注 | `updateGrowthStatus` | 新增 | 用响应中的新状态与新版本更新页面 | 409 保留草稿并重新读取；422 刷新可选状态；400 / 403 按业务码提示；超时先读取确认 |

### 修改成长状态 · 前端状态

| 页面状态 | 行为 | 来源分类 |
| --- | --- | --- |
| 无编辑权限 | 隐藏或禁用提交入口并说明原因，不以按钮状态代替服务端授权 | 演示约定 |
| 编辑中 | 目标状态只来自 `allowedTransitions`，备注不超过 `noteMaxLength` | 演示约定 |
| 提交中 | 禁用重复提交，保留表单草稿 | 演示建议 |
| 提交成功 | 从响应更新状态、版本和可选目标，不用旧值推算 | 演示约定 |
| 版本冲突 | 保留草稿，重新读取详情，展示差异并让用户重新确认 | 演示约定 |
| 迁移不允许 | 刷新可选状态并解释限制，不替用户改选目标 | 演示约定 |
| 超时或断网 | 先读取详情确认实际状态，未确认前不自动重放写请求 | 演示建议 |

### 修改成长状态 · 异常处理

| 场景 | HTTP / 业务码 | 前端处理 | 自动重试 |
| --- | --- | --- | --- |
| 无修改权限 | 403 / GROWTH_EDIT_FORBIDDEN | 停止编辑并重新读取权限 | 否 |
| 版本冲突 | 409 / GROWTH_VERSION_CONFLICT | 保留草稿，读取最新详情，用户确认后用新版本重新提交 | 否 |
| 不允许迁移 | 422 / GROWTH_TRANSITION_NOT_ALLOWED | 刷新可选状态，解释限制 | 否 |
| 参数错误 | 400 / INVALID_REQUEST | 在字段旁显示错误，保留表单 | 否 |
| 超时或断网 | 无可靠业务响应 | 先读取详情确认实际状态，再由用户决定是否重新提交 | 不重放 PATCH |

### 修改成长状态 · 验收标准

- 给定可编辑的试用服务商和版本 7，提交 `formal` 与版本 7，页面用响应中的 `formal` 和版本 8 更新，不自行推算版本。
- 给定只有查看权限的用户，编辑入口不可用；即使直接提交，返回 403 后页面也会停止编辑并重新读取权限。
- 给定旧版本 7 与服务端版本 8，收到 409 后草稿保留、详情刷新，未经用户再次确认不会发出第二次修改。
- 给定不允许的迁移，收到 422 后页面刷新可选状态并解释限制，不悄悄改写用户的选择。
- 给定网络断开，页面不清空草稿，也不自动重放 PATCH，恢复后先读取最新状态。
- 给定重复点击提交，同一轮提交中按钮禁用，用户只看到一次最终结果提示。

## 接口说明

全篇接口由下方一个 OpenAPI 3.1 片段生成统一目录，目录默认折叠，流程图里的接口节点直接打开弹窗。每个接口都带 `x-integration-status`，接口说明、参数、响应和字段说明全部使用中文，路径、字段名和枚举值保持英文。片段全部是演示定义，`GrowthHistoryEntry.previous` 用循环引用演示查看器不会无限展开。

```openapi
openapi: 3.1.0
info:
  title: 服务商成长状态演示 API（非真实项目）
  version: '1.0'
paths:
  /api/providers/{id}:
    get:
      operationId: getProvider
      summary: 查询服务商成长详情
      description: |
        读取服务商当前的成长状态、编辑权限、版本号和允许迁移的目标状态。
        进入成长页面时调用一次；修改前、版本冲突后和提交超时后也要再调用，用来拿到最新数据。
        页面用 permissions.canEditGrowthStatus 决定是否展示编辑入口，用 allowedTransitions 限制可选目标，并保留返回的 version 供下次提交。读取到目标状态不等于已经证明由本次提交造成，不要据此认为提交具备防重保证。
      x-integration-status: reuse
      x-source: 'demo: 演示契约，无真实项目来源'
      tags: [服务商成长]
      parameters:
        - name: id
          in: path
          required: true
          description: 服务商唯一标识，来自页面路由参数（演示值 provider-demo-001）。
          schema:
            type: string
            minLength: 1
        - name: includeHistory
          in: query
          required: false
          description: 是否在响应中附带最近的变更历史摘要，默认不附带。
          schema:
            type: boolean
            default: false
        - name: X-Request-ID
          in: header
          required: false
          description: 排查问题用的请求标识，由前端生成；不要放入用户敏感信息。
          schema:
            type: string
            maxLength: 64
      responses:
        '200':
          description: 读取成功，返回成长详情
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ProviderGrowthResponse'
              examples:
                trial:
                  summary: 可编辑的试用服务商
                  value:
                    data:
                      id: provider-demo-001
                      displayName: 演示服务商
                      status: trial
                      version: 7
                      allowedTransitions: [formal, restricted]
                      permissions:
                        canEditGrowthStatus: true
                        reason: null
                      note: null
                      updatedAt: '2026-10-27T08:00:00Z'
                      profile:
                        category: service
                        labels: [演示]
                        contact:
                          kind: internal
                          displayName: 演示联系人
                      history: []
                    requestId: demo-get-001
        '403':
          description: 无权查看该服务商
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/BusinessError'
        '404':
          description: 服务商不存在
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/BusinessError'
      x-business-errors:
        - code: PROVIDER_FORBIDDEN
          httpStatus: 403
          message: 无权查看该服务商
          frontend: 关闭编辑入口并显示无权限状态。
        - code: PROVIDER_NOT_FOUND
          httpStatus: 404
          message: 服务商不存在
          frontend: 展示不存在状态并允许返回列表。
  /api/providers/{id}/growth-config:
    get:
      operationId: getProviderConfig
      summary: 查询成长状态配置
      description: |
        读取各成长状态的中文标签和备注长度上限，用于渲染状态下拉和备注输入框。
        详情读取成功后调用一次。本次改造：响应新增 noteMaxLength 字段，前端不要再把备注上限写死为 200。
        配置只负责展示；实际能选哪些状态，仍以 getProvider 返回的 allowedTransitions 为准，不要根据状态标签去猜测允许的迁移。
      x-integration-status: changed
      x-source: 'demo: 演示契约，无真实项目来源；改造点为新增 noteMaxLength'
      tags: [服务商成长]
      parameters:
        - name: id
          in: path
          required: true
          description: 服务商唯一标识，与详情接口使用同一个值。
          schema:
            type: string
      responses:
        '200':
          description: 配置读取成功
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/GrowthConfig'
              example:
                statuses:
                  - value: trial
                    label: 试用
                  - value: formal
                    label: 正式
                  - value: restricted
                    label: 受限
                noteMaxLength: 200
  /api/providers/{id}/growth-history:
    get:
      operationId: getGrowthHistory
      summary: 查询成长状态变更历史
      description: |
        读取服务商最近的成长状态变更记录，按时间倒序返回，用于详情页的「变更历史」区域。
        用户展开历史区时才调用，不要在页面首屏预先请求；读取失败只影响历史区，详情页保持可用。
        演示契约没有确认是否分页、最多返回多少条，前端先按一次性展示处理，等后端确认后再补翻页。
      x-integration-status: pending
      x-source: 'demo: 演示契约，无真实项目来源；条数上限与分页方式待确认'
      tags: [服务商成长]
      parameters:
        - name: id
          in: path
          required: true
          description: 服务商唯一标识，与详情接口使用同一个值。
          schema:
            type: string
      responses:
        '200':
          description: 读取成功，返回变更记录列表
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/GrowthHistoryResponse'
              example:
                data:
                  - status: formal
                    changedAt: '2026-10-27T08:05:00Z'
                    operatorLabel: 演示管理员
                requestId: demo-history-001
        '403':
          description: 无权查看该服务商的变更历史
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/BusinessError'
  /api/providers/{id}/growth-status:
    patch:
      operationId: updateGrowthStatus
      summary: 修改服务商成长状态
      description: |
        提交成长状态变更。服务端会校验修改权限、状态迁移是否允许和版本号，成功后在响应里返回已提交的新状态和新版本。
        用户确认修改时调用。status 取自最近一次详情的 allowedTransitions；version 原样使用最近一次详情返回的值，前端不要自行加一；note 传 null 表示清空备注，不传表示保持原值，最多 200 字符。
        提交中保留草稿并禁用重复点击；成功后用响应更新页面，不用旧值推算。收到 409 时保留草稿，重新读取详情后让用户确认再提交；收到 422 时刷新可选状态并解释限制，不替用户改选目标。
        演示契约没有防重机制：响应超时后先读取详情确认实际状态，不要自动重放本请求。
      x-integration-status: new
      x-source: 'demo: 演示契约，无真实项目来源'
      tags: [服务商成长]
      parameters:
        - name: id
          in: path
          required: true
          description: 服务商唯一标识，来自页面路由参数。
          schema:
            type: string
        - name: X-Request-ID
          in: header
          required: false
          description: 排查问题用的请求标识，由前端生成；不要放入用户敏感信息。
          schema:
            type: string
            maxLength: 64
      requestBody:
        required: true
        description: 目标状态、最近一次详情返回的版本号和可选备注。
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ProviderGrowthStatusUpdateRequest'
            examples:
              promote:
                summary: 试用转正式
                value:
                  status: formal
                  version: 7
                  note: 演示资料审核完成
      responses:
        '200':
          description: 变更已提交，返回新状态与新版本
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ProviderGrowthResponse'
              example:
                data:
                  id: provider-demo-001
                  displayName: 演示服务商
                  status: formal
                  version: 8
                  allowedTransitions: [restricted]
                  permissions:
                    canEditGrowthStatus: true
                    reason: null
                  note: 演示资料审核完成
                  updatedAt: '2026-10-27T08:05:00Z'
                  profile:
                    category: service
                    labels: [演示]
                    contact:
                      kind: internal
                      displayName: 演示联系人
                  history:
                    - status: formal
                      changedAt: '2026-10-27T08:05:00Z'
                      operatorLabel: 演示管理员
                requestId: demo-patch-001
        '400':
          description: 参数不合法，例如备注超长或缺少必填字段
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/BusinessError'
        '403':
          description: 无修改权限
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/BusinessError'
        '409':
          description: 版本冲突，服务端版本已更新
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/BusinessError'
              example:
                code: GROWTH_VERSION_CONFLICT
                message: 成长状态版本已更新
                requestId: demo-conflict-001
                details:
                  currentVersion: 8
                  retryable: false
        '422':
          description: 当前状态不允许迁移到目标状态
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/BusinessError'
      x-business-errors:
        - code: INVALID_REQUEST
          httpStatus: 400
          message: 参数不合法
          frontend: 定位到字段错误并保留用户输入。
        - code: GROWTH_EDIT_FORBIDDEN
          httpStatus: 403
          message: 没有修改成长状态的权限
          frontend: 关闭编辑入口并重新读取权限。
        - code: GROWTH_VERSION_CONFLICT
          httpStatus: 409
          message: 成长状态版本已更新
          frontend: 保留草稿，读取最新详情，用户确认后用新版本重新提交。
        - code: GROWTH_TRANSITION_NOT_ALLOWED
          httpStatus: 422
          message: 当前状态不允许该迁移
          frontend: 刷新允许的目标状态并解释限制，不自动替用户选择目标。
components:
  schemas:
    GrowthStatus:
      type: string
      description: 成长状态。trial 试用，formal 正式，restricted 受限（演示取值）。
      enum: [trial, formal, restricted]
    ProviderGrowthStatusUpdateRequest:
      type: object
      additionalProperties: false
      required: [status, version]
      properties:
        status:
          $ref: '#/components/schemas/GrowthStatus'
          description: 目标状态，只能取自最近一次详情的 allowedTransitions。
        version:
          type: integer
          format: int64
          minimum: 1
          description: 最近一次详情响应返回的版本号，前端原样提交，不自行加一。
        note:
          type: string
          nullable: true
          maxLength: 200
          description: 可选变更备注。传 null 表示清空，不传表示保持原值，最多 200 字符（演示约定）。
    ProviderGrowthResponse:
      type: object
      required: [data, requestId]
      properties:
        data:
          $ref: '#/components/schemas/ProviderGrowth'
          description: 服务商成长详情。
        requestId:
          type: string
          description: 请求标识，出现问题时提供给后端排查。
    ProviderGrowth:
      allOf:
        - $ref: '#/components/schemas/ProviderIdentity'
        - type: object
          required: [status, version, allowedTransitions, permissions, updatedAt, profile, history]
          properties:
            status:
              $ref: '#/components/schemas/GrowthStatus'
              description: 服务商当前的成长状态。
            version:
              type: integer
              format: int64
              minimum: 1
              description: 当前版本号，提交修改时原样带回，用来判断期间是否有人改过。
            allowedTransitions:
              type: array
              uniqueItems: true
              items:
                $ref: '#/components/schemas/GrowthStatus'
              description: 当前状态允许迁移到的目标状态，状态下拉只展示这些。
            permissions:
              type: object
              description: 当前用户对成长状态的操作权限。
              required: [canEditGrowthStatus, reason]
              properties:
                canEditGrowthStatus:
                  type: boolean
                  description: 是否可以修改成长状态，决定是否展示编辑入口。
                reason:
                  type: [string, 'null']
                  description: 不可编辑时的原因说明，可直接展示给用户；可编辑时为 null。
            note:
              type: [string, 'null']
              maxLength: 200
              description: 最近一次变更时填写的备注，没有备注时为 null。
            updatedAt:
              type: string
              format: date-time
              description: 最近一次状态变更的时间（UTC）。
            profile:
              $ref: '#/components/schemas/ProviderProfile'
              description: 服务商资料摘要，用于详情页头部展示。
            history:
              type: array
              maxItems: 10
              items:
                $ref: '#/components/schemas/GrowthHistoryEntry'
              description: 最近的变更历史摘要，仅在请求参数 includeHistory 为 true 时有内容。
    ProviderIdentity:
      type: object
      required: [id, displayName]
      properties:
        id:
          type: string
          description: 服务商唯一标识。
        displayName:
          type: string
          maxLength: 80
          description: 服务商展示名称，最多 80 字符。
    ProviderProfile:
      type: object
      required: [category, labels, contact]
      properties:
        category:
          type: string
          enum: [service, distributor]
          description: 服务商类别。service 服务型，distributor 分销型（演示取值）。
        labels:
          type: array
          items:
            type: string
            maxLength: 30
          description: 服务商标签列表，每个标签最多 30 字符。
        contact:
          description: 联系人信息，分内部联系人和机构联系人两种形态，按 kind 区分。
          oneOf:
            - type: object
              required: [kind, displayName]
              properties:
                kind:
                  type: string
                  enum: [internal]
                  description: 联系人类型，internal 表示内部联系人。
                displayName:
                  type: string
                  description: 内部联系人的展示名称。
            - type: object
              required: [kind, organization]
              properties:
                kind:
                  type: string
                  enum: [organization]
                  description: 联系人类型，organization 表示机构联系人。
                organization:
                  type: string
                  description: 机构名称。
        restriction:
          description: 状态受限时的限制说明，没有限制时为 null。
          anyOf:
            - type: object
              properties:
                code:
                  type: string
                  description: 限制原因的稳定编码。
                message:
                  type: string
                  description: 可直接展示给用户的限制说明。
            - type: 'null'
    GrowthHistoryEntry:
      type: object
      required: [status, changedAt]
      properties:
        status:
          $ref: '#/components/schemas/GrowthStatus'
          description: 这次变更之后的成长状态。
        changedAt:
          type: string
          format: date-time
          description: 变更发生的时间（UTC）。
        operatorLabel:
          type: string
          description: 操作人的展示名，已脱敏，可直接展示。
        previous:
          $ref: '#/components/schemas/GrowthHistoryEntry'
          description: 上一条变更记录。这里用循环引用做演示，查看器会在引用处停止展开。
    GrowthHistoryResponse:
      type: object
      required: [data, requestId]
      properties:
        data:
          type: array
          items:
            $ref: '#/components/schemas/GrowthHistoryEntry'
          description: 变更记录列表，按时间倒序排列。
        requestId:
          type: string
          description: 请求标识，出现问题时提供给后端排查。
    GrowthConfig:
      type: object
      required: [statuses, noteMaxLength]
      properties:
        statuses:
          type: array
          description: 各成长状态的展示配置，用于渲染状态下拉。
          items:
            type: object
            required: [value, label]
            properties:
              value:
                $ref: '#/components/schemas/GrowthStatus'
                description: 状态取值，提交时使用。
              label:
                type: string
                description: 状态的中文标签，展示给用户。
        noteMaxLength:
          type: integer
          const: 200
          description: 备注的最大字符数，前端用它限制输入。这是本次改造新增的字段。
    BusinessError:
      type: object
      required: [code, message, requestId]
      properties:
        code:
          type: string
          description: 稳定的业务错误码，前端提示优先按它映射文案。
        message:
          type: string
          description: 服务端给出的错误说明，可作为兜底提示。
        requestId:
          type: string
          description: 请求标识，出现问题时展示给用户并提供给后端排查。
        details:
          type: object
          description: 错误的补充信息，不同错误码携带的内容不同。
          properties:
            currentVersion:
              type: integer
              description: 版本冲突时服务端当前的版本号。
            retryable:
              type: boolean
              description: 是否适合直接重试；演示中版本冲突为 false，需要用户确认后再提交。
            fields:
              type: array
              description: 参数错误时的字段级错误列表，用于定位到具体输入框。
              items:
                type: object
                required: [field, message]
                properties:
                  field:
                    type: string
                    description: 出错的字段名。
                  message:
                    type: string
                    description: 该字段的错误说明。
```

## 来源与确认事项

本表记录关键规则的分类与证据。本文全部是演示数据，没有真实项目来源，真实接入时要用项目路径、符号与已生成契约逐条替换。

| 规则 | 分类 | 来源 | 前端影响 |
| --- | --- | --- | --- |
| `getProvider` 提供状态、权限、版本和可选目标状态 | 演示约定 | 本文 `getProvider` 契约 | 两个功能都用它初始化页面，并取得提交所需的版本号 |
| `getProvider` 已存在，本次未改动 | 演示约定 | 本文 `x-integration-status: reuse` | 直接对接，无需重新联调 |
| `getProviderConfig` 本次新增 `noteMaxLength` 字段 | 演示约定 | 本文 `getProviderConfig` 的 `x-source` | 备注上限读取该字段，不再写死 200；重点回归状态标签展示 |
| `updateGrowthStatus` 是本次新增接口 | 演示约定 | 本文 `x-integration-status: new` | 需要完整联调 |
| 提交时校验版本，冲突返回 409 | 演示约定 | 本文 409 响应与 `x-business-errors` | 冲突后必须重新读取并让用户确认，不自动覆盖 |
| 成功响应代表修改已提交 | 演示约定 | 本文 `updateGrowthStatus` 描述 | 可直接用响应更新页面状态与版本 |
| `note` 传 null 与不传的差异 | 演示约定，真实接入需确认 | 本文 `updateGrowthStatus` 描述 | 防止误清空备注，提交前按用户是否改动备注决定是否携带 |
| `getGrowthHistory` 的条数上限与分页方式 | 待确认 | 没有真实项目接口 | 先一次性展示，不写翻页；确认前不承诺最多多少条 |
| 重复提交与超时重试是否安全 | 待确认 | 演示契约没有防重字段 | 超时后先读取详情，不自动重放 PATCH |
| 缓存何时失效 | 内部行为待确认 | 没有真实项目源码 | 不对刷新延迟作任何承诺 |
| 审计记录是否可供前端查询 | 待确认 | 没有真实项目接口 | 不添加不存在的审计接口 |

待确认问题，需要后端回答后才能写成确定规则：

- `getGrowthHistory` 是否分页？最多返回多少条？确认前，前端按一次性展示处理，历史很长时可能超出预期。
- 提交状态变更是否有防重机制？确认前，前端只靠按钮禁用防止重复点击，超时后先读取再决定。
- 状态变更成功后，其他页面读到的数据是否有延迟？确认前，前端以提交响应为准更新当前页，不假设其他页面立即一致。

接入真实项目时，必须用实际生成的契约和源码证据替换全部演示内容，并重新标注每个接口的复用、新增、改造状态，再运行一次严格构建。构建成功只说明文档内部一致，不能替代真实的业务联调。
