import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument } from '../scripts/lib/document.mjs';
import { renderDocument, safeSerialize } from '../scripts/lib/render.mjs';
import YAML from 'yaml';
import { fixture, contract } from './fixtures.mjs';

function payload(html) {
  const match = html.match(/<script type="application\/json" id="document-data">([\s\S]*?)<\/script>/);
  assert.ok(match, 'embedded document data exists');
  return JSON.parse(match[1]);
}

test('safe JSON serialization prevents script breakouts and round trips all Unicode', () => {
  const value = { source: '</script><script>alert("x")</script>&\u2028\u2029', nested: { text: '中文😀' } };
  const json = safeSerialize(value);
  assert.doesNotMatch(json, /[<>&\u2028\u2029]/);
  assert.deepEqual(JSON.parse(json), value);
});

test('rendered data preserves full original Markdown including BOM and CRLF', async () => {
  const source = '\uFEFF' + fixture({ prose: '原始内容 `</script>`，保留全部契约。' }).replace(/\n/g, '\r\n');
  const html = await renderDocument(parseDocument(source));
  assert.equal(payload(html).source, source);
  assert.match(html, /data-action="source-copy"/);
  assert.match(html, /data-action="source-view"/);
  assert.doesNotMatch(html, /<script[^>]*\bsrc=/i);
});

test('multiple diagram nodes bind to the same one API card', async () => {
  const model = parseDocument(fixture({ flow: 'flowchart TD\nA["API: getWidget"]\nB["API: getWidget"]\nA --> B' }));
  assert.equal(model.valid, true);
  const html = await renderDocument(model);
  assert.equal((html.match(/class="api-card /g) || []).length, 1);
  assert.equal((html.match(/data-action="api-open"/g) || []).length, 2);
  assert.doesNotMatch(html, /data-action="api-jump"/);
  assert.match(html, /data-node-type="api"/);
});

test('split OpenAPI fragments produce one collapsed catalog with no endpoint headings', async () => {
  const source = fixture() + '\n```openapi\ncomponents:\n  schemas:\n    Extra: {type: string}\n```\n';
  const model = parseDocument(source, { strict: true });
  assert.equal(model.valid, true, JSON.stringify(model.diagnostics));
  const html = await renderDocument(model);
  assert.equal((html.match(/data-api-catalog/g) || []).length, 1);
  const cards = html.match(/<details class="api-card [^>]*>/g) || [];
  assert.equal(cards.length, 1);
  assert.doesNotMatch(cards[0], /\sopen(?:\s|=|>)/);
  assert.doesNotMatch(html, /<h[1-6][^>]*>GET \/api\/widgets/);
});

test('OpenAPI descriptions render Markdown tables and lists without entering document TOC', async () => {
  const model = parseDocument(fixture(), { strict: true });
  model.apis[0].description = '## 来源补充\n\n| 条件 | 行为 |\n| --- | --- |\n| 版本失效 | 刷新数据 |\n\n- 保留草稿\n- 重新确认';
  const html = await renderDocument(model);
  assert.match(html, /<h4>来源补充<\/h4>/);
  assert.match(html, /<td>刷新数据<\/td>/);
  assert.match(html, /<li>保留草稿<\/li>/);
  const toc = html.match(/<nav class="toc"[\s\S]*?<\/nav>/)[0];
  assert.doesNotMatch(toc, /来源补充|刷新数据/);
});

test('long prose, code and Schema choose centralized density modes and preserve originals', async () => {
  const longProse = '业务说明。'.repeat(250);
  const mediumCode = Array.from({ length: 15 }, (_, i) => `line ${i}`).join('\n');
  const longCode = Array.from({ length: 45 }, (_, i) => `long line ${i}`).join('\n');
  const schema = { type: 'object', properties: Object.fromEntries(Array.from({ length: 26 }, (_, i) => [`field${i}`, { type: 'string' }])) };
  const source = fixture({ prose: longProse }) + `\n\`\`\`text\n${mediumCode}\n\`\`\`\n\n\`\`\`text\n${longCode}\n\`\`\`\n\n\`\`\`json-schema\n${JSON.stringify(schema)}\n\`\`\`\n`;
  const html = await renderDocument(parseDocument(source));
  const data = payload(html);
  assert.match(html, /class="prose-modal" data-display="modal"/);
  assert.match(html, /class="code-block" data-display="collapse"/);
  assert.match(html, /class="code-block" data-display="modal"/);
  assert.match(html, /class="schema-box" data-display="modal"/);
  assert.ok(data.contents.some(item => item.content === longProse));
  assert.ok(data.contents.some(item => item.content.trimEnd() === longCode));
  assert.deepEqual(data.schemas.find(item => item.value?.properties?.field25).value, schema);
});

test('renderer refuses a model with unresolved API or Schema contracts', async () => {
  const model = parseDocument(fixture({ flow: 'flowchart TD\nA["API: undefinedApi"]' }));
  assert.equal(model.valid, false);
  await assert.rejects(renderDocument(model), /invalid document/);
});

test('admonition labels render through the real inline dispatcher and preserve original source', async () => {
  for (const prose of ['> [!WARNING] **请先确认。**', '> [!WARNING]\n> 请先确认。']) {
    const source = fixture({ prose });
    const html = await renderDocument(parseDocument(source));
    assert.match(html, /<span class="admonition-label">注意<\/span>/);
    const main = html.match(/<main[\s\S]*?<\/main>/)[0];
    assert.doesNotMatch(main, /\[!WARNING\]/);
    assert.equal(payload(html).source, source);
  }
});

async function renderOperation(operation = {}, root = {}) {
  const spec = YAML.parse(contract);
  spec.paths = {'/api/widgets': {post: {
    operationId: 'getWidget', summary: '查询组件', description: '读取组件供页面展示。',
    responses: {'200': {description: '读取成功'}}, ...operation,
  }}};
  Object.assign(spec, root);
  return renderDocument(parseDocument(fixture({api: JSON.stringify(spec) + '\n'})));
}

test('auth badges honor root inheritance, operation overrides, anonymous alternatives and unspecified auth', async () => {
  const cases = [
    [{}, {}, 'unspecified', '认证未声明'],
    [{}, {security: [{bearer: []}]}, 'required', '需要认证'],
    [{security: []}, {security: [{bearer: []}]}, 'public', '无需认证'],
    [{security: [{}]}, {}, 'public', '无需认证'],
    [{security: [{}, {bearer: []}]}, {}, 'optional', '认证可选'],
    [{security: [{key: [], bearer: []}]}, {}, 'required', '需要认证'],
  ];
  for (const [operation, root, kind, label] of cases) {
    const html = await renderOperation(operation, root);
    assert.match(html, new RegExp(`class="auth-chip auth-${kind}"[^>]*>${label}</span>`));
    assert.match(html, /<details class="auth-info"><summary>认证详情<\/summary>/);
    assert.doesNotMatch(html, /<h3[^>]*>安全要求|<h3[^>]*>认证方式/);
  }
});

test('auth details preserve AND/OR requirements, scopes and Swagger scheme definitions outside parameters', async () => {
  const html = await renderOperation({security: [{key: [], oauth: ['read:items']}, {legacy: []}]}, {
    components: {securitySchemes: {key: {type: 'apiKey', in: 'header', name: 'X-API-Key'}, oauth: {type: 'oauth2'}}},
    securityDefinitions: {legacy: {type: 'basic'}},
  });
  assert.match(html, /X-API-Key/);
  assert.match(html, /read:items/);
  assert.match(html, /<code>key<\/code> \+ <code>oauth<\/code>/);
  assert.match(html, /<strong>legacy<\/strong>/);
  assert.doesNotMatch(html, /id="api-getWidget-tab-parameters"/);
});

test('empty parameter, request-body and business-error tabs are omitted with the first real tab selected', async () => {
  const html = await renderOperation({security: [{key: []}], 'x-business-errors': [], 'x-error-codes': {}, 'x-errors': null});
  assert.doesNotMatch(html, /id="api-getWidget-tab-(?:parameters|request|errors)"/);
  assert.match(html, /id="api-getWidget-tab-responses" role="tab" aria-selected="true"/);
  assert.doesNotMatch(html, /此接口没有独立参数|契约未声明 Request Body/);
});

test('request tabs reflect content rather than HTTP method and retain empty-object schemas', async () => {
  for (const properties of [{}, {name: {type: 'string'}}]) {
    const html = await renderOperation({requestBody: {content: {'application/json': {schema: {type: 'object', properties}}}}});
    assert.doesNotMatch(html, /id="api-getWidget-tab-parameters"/);
    assert.match(html, /id="api-getWidget-tab-request" role="tab" aria-selected="true"/);
  }
  const html = await renderOperation({parameters: [{name: 'page', in: 'query', schema: {type: 'integer'}}]});
  assert.match(html, /id="api-getWidget-tab-parameters" role="tab" aria-selected="true"/);
  assert.doesNotMatch(html, /id="api-getWidget-tab-request"/);
});

test('Swagger body and formData remain real inputs when choosing tabs', async () => {
  const body = await renderOperation({parameters: [{name: 'payload', in: 'body', schema: {type: 'object'}}]}, {swagger: '2.0'});
  assert.doesNotMatch(body, /id="api-getWidget-tab-parameters"/);
  assert.match(body, /id="api-getWidget-tab-request"/);
  const form = await renderOperation({parameters: [{name: 'attachment', in: 'formData', type: 'file'}]}, {swagger: '2.0'});
  assert.match(form, /id="api-getWidget-tab-parameters"/);
  assert.doesNotMatch(form, /id="api-getWidget-tab-request"/);
});
