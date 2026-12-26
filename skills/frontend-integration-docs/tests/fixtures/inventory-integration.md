---
title: 库存预留联调说明
version: "1.0.0"
module: inventory-reservation-fixture
description: 基于隔离演示 fixture 的库存读取、版本校验与预留响应说明。
demo: true
---
# 库存预留联调说明

> [!WARNING]
> 演示项目，非真实生产接口。本说明仅依据 sample-project/openapi.yaml 和 service.mjs；fixture 不含 Handler、鉴权、持久化或前端页面实现。

## 功能说明

读取某个 SKU 的库存快照，再携带其版本和预留数量提交预留。接口成功返回 reservationId。示例函数先比较版本，再比较可用数量；成功时返回 next 状态供调用方处理。next 不在响应 Schema 中，不能把它当作响应字段。

## 前置条件

- SKU 使用字符串；预留请求必填 sku、quantity、version。
- quantity 的契约范围是整数 1 到 10，version 使用读取到的整数版本。
- 权限、认证方式和幂等策略未定义，不能假定接口公开或重试安全。
- fixture 函数返回 next，但没有展示如何持久化；本文不声明事务或数据库更新保证。

## 业务流程

```mermaid
flowchart TD
S((开始))
GET["API: getInventory"]
READY{"读取成功？"}
EDIT["填写数量并保留快照版本"]
POST["API: reserveInventory"]
OK{"HTTP 201？"}
DONE["展示 reservationId"]
VERSION{"409 为版本冲突？"}
EV["ERROR: VERSION_CONFLICT"]
ES["ERROR: INSUFFICIENT_STOCK"]
NET["ERROR: 网络或未定义结果，保留上下文"]
F((结束))
S --> GET
GET --> READY
READY -->|成功| EDIT
READY -->|失败| NET
EDIT --> POST
POST --> OK
OK -->|成功| DONE
OK -->|409| VERSION
OK -->|其他或无响应| NET
VERSION -->|VERSION_CONFLICT| EV
VERSION -->|INSUFFICIENT_STOCK| ES
DONE --> F
```

该流程中的加载、输入和结果展示是前端建议，契约没有规定 UI。VERSION 节点只区分 fixture 已定义的两个 409 业务码；其他错误进入未定义结果，不补造业务码。

## 接口说明

下方完整复制 fixture OpenAPI 1.0.0，包含两个 API 及全部本地引用依赖。没有从外部文件动态加载契约。

```openapi
openapi: 3.0.3
info:
  title: Inventory reservation fixture
  version: 1.0.0
paths:
  /inventory/{sku}:
    get:
      operationId: getInventory
      summary: 查询可用库存
      parameters:
        - {name: sku, in: path, required: true, schema: {type: string}}
      responses:
        '200':
          description: 库存快照
          content:
            application/json:
              schema: {$ref: '#/components/schemas/Inventory'}
  /reservations:
    post:
      operationId: reserveInventory
      summary: 预留库存
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [sku, quantity, version]
              properties:
                sku: {type: string}
                quantity: {type: integer, minimum: 1, maximum: 10}
                version: {type: integer}
      responses:
        '201':
          description: 预留成功
          content:
            application/json:
              schema:
                type: object
                required: [reservationId]
                properties:
                  reservationId: {type: string}
        '409':
          description: 版本冲突或库存不足
          content:
            application/json:
              schema: {$ref: '#/components/schemas/Conflict'}
components:
  schemas:
    Inventory:
      type: object
      required: [sku, available, version]
      properties:
        sku: {type: string}
        available: {type: integer, minimum: 0}
        version: {type: integer}
    Conflict:
      type: object
      required: [code]
      properties:
        code: {type: string, enum: [VERSION_CONFLICT, INSUFFICIENT_STOCK]}

```

## 前端交互规则

| 场景 | 建议交互 | 确认程度 |
| --- | --- | --- |
| 读取中 | 暂停依赖库存快照的提交 | 建议，fixture 无页面 |
| 输入数量 | 在客户端检查 1..10 的整数范围 | 范围已由契约确认，UI 为建议 |
| 提交中 | 禁用同一轮重复提交 | 建议；不等于后端幂等保证 |
| 201 | 展示服务端返回的 reservationId | 响应字段已确认 |
| 409 VERSION_CONFLICT | 保留输入，重新读取库存版本，让用户确认后再提交 | 错误已确认，恢复交互为建议 |
| 409 INSUFFICIENT_STOCK | 说明库存不足并允许修改数量，建议重读库存 | 错误已确认，恢复交互为建议 |
| 超时 | 保留上下文，避免自动重复写请求，先确认真实重试机制 | 建议，幂等策略待确认 |

## 异常处理

| HTTP / code | 已确认行为 | 来源 |
| --- | --- | --- |
| 409 / VERSION_CONFLICT | request.version 不等于 current.version 时返回；优先于库存检查 | service.mjs reserve 第一分支 |
| 409 / INSUFFICIENT_STOCK | 版本一致且 quantity 大于 available 时返回 | service.mjs reserve 第二分支 |
| 其他 HTTP / 网络异常 | 无 fixture 契约保证，不推测响应结构 | 待确认 |

## 验收标准

- 给定 current.version=4、request.version=3，即使数量也超过库存，reserve 返回 409 和 VERSION_CONFLICT。
- 给定版本一致、available=2、quantity=3，reserve 返回 409 和 INSUFFICIENT_STOCK。
- 给定版本一致、available=5、quantity=2，reserve 返回 201 和 reservationId，并在内部 next 中返回 available=3、version 增加 1。
- 给定读取成功，预留请求包含 sku、quantity、version；quantity 符合契约整数 1..10。
- 前端不会把 next 当作 HTTP 响应字段，成功响应只按嵌入 Schema 消费。
- 离线 file:// HTML 可以展开两个接口、查看本地 Schema、复制完整原稿，不访问 fixture API。

## 来源与确认事项

| 规则 | 分类 | 原始证据 | 前端影响 |
| --- | --- | --- | --- |
| GET /inventory/{sku} 与 POST /reservations | 已确认 | tests/fixtures/sample-project/openapi.yaml paths | 只记录这两个操作，不增加不存在的接口 |
| quantity 1..10 | 已确认契约 | openapi.yaml reserveInventory.requestBody | 客户端检查范围 |
| 版本检查先于库存检查 | 已确认源码 | tests/fixtures/sample-project/service.mjs reserve | 两条件同时失败优先处理版本冲突 |
| next 的库存扣减与版本增加 | 内部行为 | service.mjs reserve 成功分支 | 不写成 HTTP 响应字段或持久化承诺 |
| 认证与权限 | 待确认 | 两份 fixture 均无定义 | 不虚构角色或 token |
| 幂等与超时重试 | 待确认 | 无幂等字段、存储或路由实现 | 不声明可安全重放 |
| quantity 是否由 Handler 校验 | 待确认 | Schema 有范围，reserve 函数无范围检查，Handler 缺失 | 不能把直接函数行为当完整 HTTP 校验保证 |
| 事务与持久化 | 待确认 | fixture 仅返回 next，没有数据库 | 不声明已落库 |

本说明的 UI 建议尚未获得产品确认。真实接入时应继续补充 Handler、权限、持久化和前端证据，再确认建议是否适用。
