import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';
import { buildAnnotationManifest } from '../scripts/lib/annotations.mjs';
import { parseDocument } from '../scripts/lib/document.mjs';
import { fixture } from './fixtures.mjs';

const runtime = await readFile(new URL('../assets/renderer/components/runtime-annotations.js', import.meta.url), 'utf8');
function client(model, localStorage = {getItem: () => null, setItem: () => {}}) {
  const sandbox = {docData: {source: model.source, annotations: buildAnnotationManifest(model)}, localStorage};
  runInNewContext(runtime + '\nglobalThis.client = {formatAnnotationExport, validateAnnotationTemplate, loadAnnotations, persistAnnotations, annotationState, activeAnnotationEntries};', sandbox);
  return sandbox.client;
}

test('source fingerprint preserves raw BOM/CRLF and document identity isolates paths and versions', () => {
  const source = '﻿' + fixture().replace(/\n/g, '\r\n');
  const one = buildAnnotationManifest(parseDocument(source, {file: '/repo/docs/one.md'}));
  const two = buildAnnotationManifest(parseDocument(source, {file: '/repo/docs/two.md'}));
  const revised = buildAnnotationManifest(parseDocument(source + '\n', {file: '/repo/docs/one.md'}));
  assert.equal(one.document.fingerprint, createHash('sha256').update(source).digest('hex'));
  assert.notEqual(one.document.identity, two.document.identity);
  assert.notEqual(one.document.identity, revised.document.identity);
  assert.equal(one.document.sourcePath, '/repo/docs/one.md');
  assert.equal(buildAnnotationManifest(parseDocument(fixture())).document.sourcePath, null);
});

test('duplicate headings and repeated API appearances produce distinct sections and one shared API target', () => {
  const source = fixture({flow: 'flowchart LR\nA[["API: getWidget"]]\nB["API: getWidget"]\nA --> B'}) + '\n## 相同标题\n内容甲\n## 相同标题\n内容乙\n';
  const model = parseDocument(source);
  const manifest = buildAnnotationManifest(model);
  assert.equal(manifest.targets.filter(item => item.kind === 'api').length, 1);
  const headings = manifest.targets.filter(item => item.title === '相同标题');
  assert.equal(headings.length, 2);
  assert.notEqual(headings[0].id, headings[1].id);
  assert.match(headings[0].excerpt, /内容甲/);
  assert.doesNotMatch(headings[0].excerpt, /内容乙/);
});

test('operation targets point to the real AST definition across OpenAPI fragments and path-item refs', () => {
  const api = `paths:
  /widgets:
    $ref: '#/components/pathItems/Widget'
`;
  const source = fixture({api}) + '\n```openapi\ncomponents:\n  pathItems:\n    Widget:\n      get:\n        operationId: getWidget\n        summary: 读取组件\n        responses:\n          "200": {description: 成功}\n```\n';
  const model = parseDocument(source);
  assert.equal(model.valid, true, JSON.stringify(model.diagnostics));
  const target = buildAnnotationManifest(model).targets.find(item => item.kind === 'api');
  assert.equal(target.pointer, '#/components/pathItems/Widget/get');
  assert.equal(target.line, source.split('\n').findIndex(line => line.trim() === 'operationId: getWidget') + 1);
  assert.match(target.excerpt, /^\s*operationId: getWidget/m);
  assert.ok(target.endLine >= target.line);
});

test('export preserves annotations and substitutes only original template placeholders once', () => {
  const model = parseDocument(fixture(), {file: '/repo/联调.md'});
  const app = client(model);
  const target = buildAnnotationManifest(model).targets.find(item => item.kind === 'api');
  const text = '补充中文\n```js\nconst x = "{{source}}";\n```\n包含 `反引号` 和 😀';
  app.annotationState.notes.set(target.id, {text});
  const output = app.formatAnnotationExport();
  assert.match(output, /文件："\/repo\/联调.md"/);
  assert.match(output, /sha256:[a-f0-9]{64}/);
  assert.match(output, /operationId：getWidget/);
  assert.match(output, /源稿位置：L\d+/);
  assert.ok(output.includes(text));
  assert.match(output, /````markdown/);
  assert.equal(output.split('### A001').length - 1, 2);
  assert.ok(!output.includes('### 完整原稿'));
  app.annotationState.settings.includeSource = true;
  assert.ok(app.formatAnnotationExport().includes(model.source));
  assert.equal(model.source, fixture());
});

test('template errors are actionable and cannot omit required context or execute expressions', () => {
  const app = client(parseDocument(fixture()));
  for (const template of ['', '{{source}} {{annotations}}', '{{source}} {{locations}} {{annotations}} {{unknown}}', '{{source}} {{locations}} {{annotations}} {{broken']) {
    assert.throws(() => app.validateAnnotationTemplate(template), /模板|缺少|占位符/);
  }
  assert.equal(app.validateAnnotationTemplate('{{source}}\n{{locations}}\n{{annotations}}'), '{{source}}\n{{locations}}\n{{annotations}}');
});

test('local storage restores only known targets and failures keep notes in memory', () => {
  const model = parseDocument(fixture());
  const target = buildAnnotationManifest(model).targets[0];
  const saved = JSON.stringify({version: 1, notes: {[target.id]: {text: '保留标注'}, 'heading:unknown': {text: '不属于本文'}}, settings: {template: '{{source}}\n{{locations}}\n{{annotations}}', includeSource: false}});
  const app = client(model, {getItem: () => saved, setItem: () => {throw new Error('quota');}});
  app.loadAnnotations();
  assert.equal(app.annotationState.notes.size, 1);
  app.persistAnnotations();
  assert.equal(app.annotationState.persistent, false);
  assert.equal(app.annotationState.notes.get(target.id).text, '保留标注');
  assert.ok(app.formatAnnotationExport().includes('保留标注'));
  const blocked = client(model, {getItem: () => {throw new Error('denied');}, setItem: () => {throw new Error('denied');}});
  blocked.loadAnnotations();
  assert.equal(blocked.annotationState.persistent, false);
});
