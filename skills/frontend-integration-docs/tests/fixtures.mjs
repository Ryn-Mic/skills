export const contract = `paths:
  /api/widgets/{id}:
    parameters:
      - name: id
        in: path
        required: true
        description: 组件唯一标识。
        schema: {type: string}
    get:
      operationId: getWidget
      summary: 读取组件
      description: 读取单个组件，用于页面初始化展示。
      x-integration-status: reuse
      responses:
        '200':
          description: 成功
          content:
            application/json:
              schema: {$ref: '#/components/schemas/Widget'}
components:
  schemas:
    Widget:
      type: object
      required: [id]
      properties:
        id: {type: string, description: 组件标识。}
        next: {$ref: '#/components/schemas/Widget'}
`;

export function fixture({ api = contract, flow = 'flowchart LR\nS((开始))\nA["API: getWidget"]\nE((结束))\nS --> A\nA --> E', prose = '' } = {}) {
  return `---\ntitle: 测试文档\nversion: "1.0"\nmodule: test\ndescription: 用于自动化测试的文档\n---\n# 测试文档\n## 功能说明\n${prose || '测试组件读取。'}\n## 前置条件\n具备读取权限。\n## 业务流程\n\`\`\`mermaid\n${flow}\n\`\`\`\n## 接口说明\n\`\`\`openapi\n${api}\`\`\`\n## 前端交互规则\n读取时展示加载状态。\n## 异常处理\n显示可重试提示。\n## 验收标准\n- 获取并显示组件信息。\n`;
}
