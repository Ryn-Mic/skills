import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument, markdown } from '../scripts/lib/document.mjs';
import { resolveRef } from '../scripts/lib/openapi.mjs';

const frontmatter = '---\ntitle: 联调说明\nversion: 1.0\nmodule: integration-test\ndescription: 测试输入\n---\n# 联调说明\n';
const contract = `paths:
  /api/providers/{id}:
    parameters:
      - in: path
        name: id
        required: true
        schema: {type: string}
      - in: query
        name: mode
        schema: {type: string, enum: [full]}
    get:
      operationId: getProvider
      summary: 查询服务商
      parameters:
        - in: query
          name: mode
          schema: {type: string, enum: [compact]}
      responses:
        '200':
          description: 查询成功
          content:
            application/json:
              schema: {$ref: '#/components/schemas/Provider'}
components:
  schemas:
    Provider:
      type: object
      required: [id]
      properties:
        id: {type: string}
        parent: {$ref: '#/components/schemas/Provider'}
`;
const fence = (language, value) => `\n\n\`\`\`${language}\n${value}\n\`\`\`\n`;
const document = (extra = '', api = contract) => frontmatter + fence('openapi', api) + extra;
const errors = parsed => parsed.diagnostics.filter(diagnostic => diagnostic.severity === 'error');

test('input LR, TD and TB directions normalize to the renderer policy without strict warnings', () => {
  const bodies = [];
  for (const direction of ['LR', 'TD', 'TB']) {
    const source = document(fence('mermaid', `flowchart ${direction}\nS((开始))\nA["API: getProvider"]\nE((结束))\nS --> A\nA --> E`));
    const parsed = parseDocument(source, { strict: true });
    assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
    assert.equal(parsed.flows[0].direction, 'LR');
    assert.equal(parsed.diagnostics.length, 0);
    assert.equal(parsed.source, source);
    bodies.push(parsed.flows[0]);
  }
  assert.deepEqual(bodies[0], bodies[1]);
  assert.deepEqual(bodies[1], bodies[2]);
});

test('parses Markdown, source locations, heading anchors and inline API dependency closure', () => {
  const parsed = parseDocument(document('\n## 功能说明\n**业务**：安全查看。\n\n| 字段 | 类型 |\n|---|---|\n| id | string |\n'), { file: 'guide.md', strict: true });
  assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.frontmatter.version, 1);
  assert.equal(parsed.apis.length, 1);
  assert.equal(parsed.apis[0].operationId, 'getProvider');
  assert.equal(parsed.apis[0].parameters.length, 2);
  assert.deepEqual(parsed.apis[0].parameters.find(parameter => parameter.name === 'mode').schema.enum, ['compact']);
  assert.equal(parsed.headings[0].line, 7);
  assert.ok(parsed.tokens.some(token => token.type === 'table_open'));
  assert.equal(parsed.tokens.find(token => token.type === 'heading_open').attrGet('id'), '联调说明');
  assert.equal(parsed.diagnostics.length, 0);
  const definition = resolveRef('#/components/schemas/Provider', parsed.specification);
  assert.equal(definition.properties.parent.$ref, '#/components/schemas/Provider');
  assert.equal(parsed.stats.schemas, 1);
});

test('heading IDs remain globally unique with duplicate and naturally suffixed names', () => {
  const parsed = parseDocument(document('\n## A\n## A\n## A-2\n## A\n## A-2\n'));
  const ids = parsed.headings.map(heading => heading.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.slice(1), ['a', 'a-2', 'a-2-2', 'a-3', 'a-2-3']);
});

test('heading hierarchy and frontmatter errors carry file and line context', () => {
  const parsed = parseDocument('---\ntitle: Broken\n---\n# One\n### Jump\n# Two', { file: 'broken.md' });
  assert.equal(parsed.valid, false);
  assert.ok(errors(parsed).some(error => error.code === 'FRONTMATTER_REQUIRED'));
  assert.ok(errors(parsed).some(error => error.code === 'HEADING_LEVEL' && error.line === 5));
  assert.ok(errors(parsed).some(error => error.code === 'HEADING_H1'));
  assert.ok(errors(parsed).every(error => error.file === 'broken.md' && error.column === 1));
});

test('endpoint-specific headings must move their prose into the embedded operation', () => {
  for (const title of ['GET /api/providers/{id}', '1.2 GET `/api/providers/{id}`', 'GET /api/providers/{id} — 查询服务商', '接口 GET /api/providers/{id}']) {
    const source = document(`\n## ${title}\n重复的接口字段说明。\n`);
    const parsed = parseDocument(source, { file: 'operation-heading.md' });
    const diagnostic = errors(parsed).find(error => error.code === 'API_OPERATION_HEADING');
    assert.ok(diagnostic, title);
    assert.equal(diagnostic.line, source.split('\n').findIndex(line => line.startsWith('## ')) + 1);
    assert.equal(diagnostic.file, 'operation-heading.md');
    assert.match(diagnostic.message, /字段\/说明\/示例写入对应 OpenAPI/);
    assert.equal(parsed.valid, false);
  }
});

test('business flow headings and unknown endpoint names do not trigger the API heading rule', () => {
  for (const title of ['权限与版本判断', 'GET 请求与状态更新流程', 'GET /api/providers/{id} 与状态校验的业务流程', 'GET /api/providers/{id}/history', 'PATCH /api/providers/{id}']) {
    const parsed = parseDocument(document(`\n## ${title}\n业务步骤。\n`));
    assert.equal(parsed.valid, true, `${title}: ${JSON.stringify(parsed.diagnostics)}`);
    assert.ok(!parsed.diagnostics.some(error => error.code === 'API_OPERATION_HEADING'));
  }
});

test('merges separate OpenAPI fragments before resolving local pointers', () => {
  const paths = contract.slice(0, contract.indexOf('components:'));
  const components = contract.slice(contract.indexOf('components:'));
  const parsed = parseDocument(document(fence('openapi', components), paths));
  assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
  assert.equal(resolveRef('#/components/schemas/Provider/properties/id', parsed.specification).type, 'string');
  assert.throws(() => resolveRef('swagger.yaml#/Provider', parsed.specification), /local references/);
  assert.throws(() => resolveRef('#/components/schemas/Missing', parsed.specification), /Unresolved/);
});

test('rejects unresolved and external references without network access', () => {
  for (const ref of ['#/components/schemas/Missing', 'https://example.test/schema.json', './swagger.json']) {
    const parsed = parseDocument(document('', contract.replace('#/components/schemas/Provider', ref)));
    assert.equal(parsed.valid, false);
    assert.ok(errors(parsed).some(error => error.code === 'OPENAPI_REF' && error.line > 7));
  }
});

test('conflicting schemas and duplicate operation IDs fail validation', () => {
  const conflicting = parseDocument(document(fence('openapi', 'components:\n  schemas:\n    Provider: {type: string}')));
  assert.ok(errors(conflicting).some(error => error.code === 'OPENAPI_CONFLICT'));
  const duplicate = parseDocument(document(fence('openapi', 'paths:\n  /api/other:\n    get:\n      operationId: getProvider\n      responses:\n        "200": {description: OK}')));
  assert.ok(errors(duplicate).some(error => error.code === 'OPERATION_DUPLICATE'));
});

test('malformed parameter, request, response and JSON Schema structures fail', () => {
  const inputs = [
    contract.replace('required: true', 'required: false'),
    contract.replace('operationId: getProvider', 'operationId: getProvider\n      requestBody: {content: {}}'),
    contract.replace("responses:\n        '200':", 'responses: []\n      x-unused:\n        unused:'),
    contract.replace('schema: {type: string}', 'schema: {type: nonexistent}'),
  ];
  for (const input of inputs) assert.equal(parseDocument(document('', input)).valid, false);
  assert.equal(parseDocument(document(fence('json', '{invalid}'))).valid, false);
  assert.equal(parseDocument(document(fence('jsonschema', '{"type":"object","required":"id"}'))).valid, false);
  assert.equal(parseDocument(document(fence('jsonschema', 'false'))).valid, true);
});

test('malformed null contracts produce diagnostics rather than throwing', () => {
  for (const value of ['null', 'false', '[]', '42', 'text']) {
    const api = `paths:\n  /example:\n    get:\n      operationId: getExample\n      requestBody: ${value}\n      responses:\n        '200': ${value}`;
    const parsed = parseDocument(document('', api));
    assert.equal(parsed.valid, false, value);
    assert.ok(errors(parsed).length >= 2, value);
  }
});

test('Swagger 2 body, response and global security normalize for one renderer', () => {
  const swagger = `swagger: '2.0'
security: [{bearer: []}]
paths:
  /example:
    post:
      operationId: createExample
      parameters:
        - {in: body, name: payload, required: true, schema: {$ref: '#/definitions/Payload'}}
      responses:
        '201': {description: Created, schema: {$ref: '#/definitions/Payload'}, examples: {application/json: {id: 123}}}
definitions:
  Payload: {type: object, properties: {id: {type: integer}}}
`;
  const parsed = parseDocument(document('', swagger));
  assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.apis[0].requestBody.content['application/json'].schema.$ref, '#/definitions/Payload');
  assert.equal(parsed.apis[0].responses['201'].content['application/json'].schema.$ref, '#/definitions/Payload');
  assert.deepEqual(parsed.apis[0].responses['201'].content['application/json'].example, { id: 123 });
  assert.deepEqual(parsed.apis[0].security, [{ bearer: [] }]);
});

test('Swagger 2 file responses preserve the original contract and declared media types', () => {
  const mediaType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const swagger = `swagger: '2.0'
produces: [${mediaType}]
paths:
  /exports:
    get:
      operationId: downloadExport
      responses:
        '200': {description: Download, schema: {type: file}}
`;
  const source = document('', swagger);
  const parsed = parseDocument(source, { strict: true });
  assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.diagnostics.length, 0);
  assert.equal(parsed.source, source);
  const original = parsed.specification.paths['/exports'].get.responses['200'];
  assert.deepEqual(original, { description: 'Download', schema: { type: 'file' } });
  assert.deepEqual(parsed.specification.produces, [mediaType]);
  assert.deepEqual(parsed.apis[0].responses['200'].content[mediaType].schema, { type: 'string', format: 'binary' });
  assert.equal(original.schema.type, 'file');
});

test('Swagger 2 shared response references support file downloads and multipart uploads', () => {
  const swagger = `swagger: '2.0'
paths:
  /exports:
    get:
      operationId: downloadSharedExport
      produces: [application/octet-stream]
      responses:
        '200': {$ref: '#/responses/ExportAlias'}
    post:
      operationId: uploadExport
      consumes: [multipart/form-data]
      parameters:
        - {in: formData, name: file, required: true, type: file}
      responses:
        '204': {description: Uploaded}
responses:
  ExportAlias: {$ref: '#/responses/ExportFile'}
  ExportFile: {description: Download, schema: {type: file}}
`;
  const parsed = parseDocument(document('', swagger), { strict: true });
  assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.diagnostics.length, 0);
  assert.deepEqual(parsed.specification.paths['/exports'].get.responses['200'], { $ref: '#/responses/ExportAlias' });
  assert.deepEqual(parsed.specification.responses.ExportFile, { description: 'Download', schema: { type: 'file' } });
  assert.deepEqual(parsed.apis[0].responses['200'].content['application/octet-stream'].schema, { type: 'string', format: 'binary' });
  assert.equal(parsed.apis[1].parameters[0].type, 'file');
});

test('file remains invalid in OpenAPI 3, standalone JSON Schema and nested Swagger schemas', () => {
  const swaggerResponse = schema => `swagger: '2.0'
paths:
  /exports:
    get:
      operationId: downloadInvalidExport
      responses:
        '200': {description: Download, schema: ${schema}}
`;
  const inputs = [
    document('', swaggerResponse('{type: file}').replace("swagger: '2.0'", 'openapi: 3.0.3')),
    document('', `openapi: 3.1.0
paths:
  /exports:
    get:
      operationId: downloadInvalidExport
      responses:
        '200': {description: Download, content: {application/octet-stream: {schema: {type: file}}}}
`),
    document(fence('jsonschema', '{"type":"file"}')),
    ...[
      '{type: object, properties: {attachment: {type: file}}}',
      '{type: array, items: {type: file}}',
      '{type: object, additionalProperties: {type: file}}',
      '{allOf: [{type: file}]}',
      '{type: file, properties: {attachment: {type: file}}}',
      '{type: [file, string]}',
    ].map(schema => document('', swaggerResponse(schema))),
    document('', swaggerResponse('{$ref: "#/definitions/File"}') + 'definitions:\n  File: {type: file}\n'),
    document('', swaggerResponse('{type: string}').replace('      responses:', '      parameters:\n        - {in: body, name: payload, schema: {type: file}}\n      responses:')),
  ];
  for (const source of inputs) {
    const parsed = parseDocument(source, { strict: true });
    assert.equal(parsed.valid, false, source);
    assert.ok(errors(parsed).some(error => error.code === 'SCHEMA_TYPE'), source);
  }
});

test('path item references preserve a source block location for API placement', () => {
  const input = `paths:\n  /example:\n    $ref: '#/components/pathItems/Example'\ncomponents:\n  pathItems:\n    Example:\n      get:\n        operationId: getExample\n        responses:\n          '200': {description: OK}`;
  const source = document('', input);
  const parsed = parseDocument(source);
  assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
  assert.equal(parsed.apis[0].line, source.split('\n').findIndex(line => line.includes('/example:')) + 1);
});

test('Swagger 2 binary response normalizes without rewriting its source schema', () => {
  const swagger = `swagger: '2.0'
paths:
  /files/{fileId}/content:
    get:
      operationId: readOriginalFile
      produces: [application/octet-stream]
      parameters: [{name: fileId, in: path, required: true, type: string}]
      responses:
        '200': {description: Original bytes, schema: {type: file}}
`;
  const parsed = parseDocument(document('', swagger), { strict: true });
  assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
  assert.deepEqual(parsed.apis[0].responses['200'].content['application/octet-stream'].schema, { type: 'string', format: 'binary' });
  assert.deepEqual(parsed.specification.paths['/files/{fileId}/content'].get.responses['200'].schema, { type: 'file' });
  assert.ok(parsed.source.includes('schema: {type: file}'));
});

test('OpenAPI 3 and JSON schemas do not accept the Swagger-only file type', () => {
  const openapi = `openapi: 3.1.0
paths:
  /file:
    get:
      operationId: readInvalidFile
      responses:
        '200':
          description: Invalid OpenAPI type
          content:
            application/octet-stream:
              schema: {type: file}
`;
  const parsed = parseDocument(document('', openapi), { strict: true });
  assert.equal(parsed.valid, false);
  assert.ok(errors(parsed).some(error => error.code === 'SCHEMA_TYPE'));
  assert.equal(parseDocument(document(fence('json-schema', '{"type":"file"}'))).valid, false);
});

const goodFlow = `flowchart LR
S((开始))
A["API: getProvider"]
D{"版本 > 0"}
subgraph P["并行业务处理 · 无先后顺序"]
P1{{"计算成长配置"}}
P2{{"检查业务条件"}}
end
E["ERROR: 状态冲突"]
T((结束))
S --> A
A --> D
D -->|通过| P
D -->|失败| E
P --> T
E --> T`;

test('custom flow AST binds API nodes and preserves unordered groups without member edges', () => {
  const parsed = parseDocument(document(fence('mermaid', goodFlow)));
  assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
  const flow = parsed.flows[0];
  assert.equal(flow.direction, 'LR');
  assert.deepEqual(new Set(flow.nodes.map(node => node.type)), new Set(['terminal', 'api', 'decision', 'parallel', 'error']));
  assert.equal(flow.nodes.find(node => node.type === 'api').operationId, 'getProvider');
  assert.deepEqual(flow.groups[0].nodeIds, ['P1', 'P2']);
  assert.ok(flow.edges.every(edge => !['P1', 'P2'].includes(edge.from) && !['P1', 'P2'].includes(edge.to)));
});

test('API references, decision branch labels and group invariants are strict', () => {
  const invalid = [
    goodFlow.replace('API: getProvider', 'API: missing'),
    goodFlow.replace('D -->|通过| P', 'D --> P'),
    goodFlow.replace('P2{{"检查业务条件"}}', 'P2{{"API: getProvider"}}'),
    goodFlow.replace('P2{{"检查业务条件"}}', 'P2["普通矩形"]'),
    goodFlow.replace('P2{{"检查业务条件"}}', 'P2{{"检查业务条件"}}\nP1 --> P2'),
    goodFlow.replace('P --> T', 'P1 --> T'),
  ];
  for (const input of invalid) {
    const parsed = parseDocument(document(fence('mermaid', input)), { file: 'flow.md' });
    assert.equal(parsed.valid, false, input);
    assert.ok(errors(parsed).some(error => error.code.startsWith('FLOW_') && error.line > 7));
  }
});

test('restricted Mermaid rejects arbitrary styles, HTML, scripts and graph types', () => {
  const invalid = [
    'sequenceDiagram\nA->>B: hello',
    'flowchart TD\nA["ok"]\nclick A "javascript:alert(1)"',
    'flowchart TD\nA["ok"]\nclassDef default fill:red',
    'flowchart TD\nA["<img src=x onerror=alert(1)>"]',
    'flowchart TD\n%%{init: {}}%%\nA["ok"]',
    'flowchart TD\nA["ok"]:::custom',
    'flowchart TD\nA["ok"];B["other"]',
  ];
  for (const input of invalid) assert.equal(parseDocument(document(fence('mermaid', input))).valid, false, input);
});

test('Markdown HTML and script URLs stay inert, and raw source stays byte-for-byte intact', () => {
  const input = document('\n<script>globalThis.pwned=true</script>\n\n[bad](javascript:alert(1))\n\n<img src="https://example.test/tracker" onerror="alert(1)">\n');
  const parsed = parseDocument(input);
  assert.equal(parsed.source, input);
  const output = markdown.renderer.render(parsed.tokens, markdown.options, {});
  assert.ok(!output.includes('<script>'));
  assert.ok(!output.includes('<img'));
  assert.ok(!output.includes('href="javascript:'));
  assert.ok(output.includes('&lt;script&gt;'));
});

test('special own contract names remain intact without prototype pollution', () => {
  const payload = `components:
  __proto__:
    pollutedByIntegrationDocs: true
  schemas:
    constructor:
      type: object
      required: [constructor]
      properties:
        constructor: {type: string}
        prototype: {type: boolean}
        __proto__: {$ref: '#/components/schemas/__proto__'}
    __proto__: {type: string, enum: [safe]}
    prototype: {$ref: '#/components/schemas/constructor/properties/constructor'}
definitions:
  __proto__: {type: string}
  constructor: {type: integer}
  prototype: {type: boolean}`;
  const parsed = parseDocument(document(fence('openapi', payload)), { strict: true });
  assert.equal(parsed.valid, true, JSON.stringify(parsed.diagnostics));
  assert.equal(Object.prototype.pollutedByIntegrationDocs, undefined);
  for (const dictionary of [parsed.specification, parsed.specification.paths, parsed.specification.paths['/api/providers/{id}'], parsed.specification.components, parsed.specification.components.schemas, parsed.specification.components.__proto__, parsed.specification.definitions]) assert.equal(Object.getPrototypeOf(dictionary), null);
  assert.deepEqual(Object.keys(resolveRef('#/components/schemas/constructor/properties', parsed.specification)), ['constructor', 'prototype', '__proto__']);
  assert.deepEqual(resolveRef('#/components/schemas/__proto__', parsed.specification).enum, ['safe']);
  assert.equal(resolveRef('#/definitions/constructor', parsed.specification).type, 'integer');
  const roundTrip = JSON.parse(JSON.stringify(parsed.specification));
  assert.equal(Object.hasOwn(roundTrip.components.schemas, '__proto__'), true);
  assert.equal(roundTrip.components.schemas.constructor.properties.constructor.type, 'string');
  assert.equal(Object.prototype.pollutedByIntegrationDocs, undefined);
});

test('YAML alias cycles fail safely while schema $ref cycles remain valid', () => {
  const payload = 'components:\n  schemas:\n    Loop: &loop\n      properties:\n        child: *loop';
  const parsed = parseDocument(document(fence('openapi', payload)));
  assert.equal(parsed.valid, false);
  assert.ok(errors(parsed).some(error => error.code === 'OPENAPI_PARSE' && /Cyclic YAML aliases/.test(error.message)));
  assert.equal(Object.prototype.pollutedByIntegrationDocs, undefined);
  assert.equal(parseDocument(document()).valid, true);
});

test('non-finite YAML numbers fail instead of silently serializing as null', () => {
  for (const scalar of ['.inf', '-.inf', '.nan']) {
    const parsed = parseDocument(document(fence('openapi', `components:\n  schemas:\n    Limit: {type: number, default: ${scalar}}`)), { file: 'limits.md' });
    assert.equal(parsed.valid, false);
    assert.ok(errors(parsed).some(error => error.code === 'OPENAPI_PARSE' && /Non-finite YAML numbers/.test(error.message) && error.file === 'limits.md' && error.line > 7));
  }
});

test('warnings are promoted to errors by strict mode', () => {
  const source = frontmatter + '\n## 功能说明\nNo API yet.\n';
  assert.equal(parseDocument(source).valid, true);
  assert.equal(parseDocument(source).stats.warnings, 1);
  const strict = parseDocument(source, { strict: true });
  assert.equal(strict.valid, false);
  assert.ok(strict.diagnostics.some(diagnostic => diagnostic.code === 'NO_API' && diagnostic.severity === 'error'));
});
