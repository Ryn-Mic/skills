import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument } from '../scripts/lib/document.mjs';
import { applyIntegrationLint } from '../scripts/lib/lint.mjs';
import { fixture, contract } from './fixtures.mjs';

const STATUS = '      x-integration-status: reuse\n';
const NO_API_FLOW = 'flowchart LR\nS((开始))\nE((结束))\nS --> E';
const lint = (api, { strict = false, flow } = {}) => applyIntegrationLint(parseDocument(fixture(flow ? { api, flow } : { api }), { strict }), { strict });
const codes = model => model.diagnostics.map(diagnostic => diagnostic.code);

test('a Chinese contract with status and flow coverage passes strict lint', () => {
  const model = lint(contract, { strict: true });
  assert.equal(model.valid, true, JSON.stringify(model.diagnostics));
  assert.equal(model.diagnostics.length, 0);
  assert.equal(model.stats.integration.inFlow, 1);
  assert.equal(model.stats.integration.status.reuse, 1);
});

test('missing integration status warns and strict mode promotes it to an error', () => {
  const api = contract.replace(STATUS, '');
  const loose = lint(api);
  assert.ok(codes(loose).includes('API_STATUS_MISSING'));
  assert.equal(loose.valid, true);
  assert.equal(loose.stats.integration.status.unset, 1);
  const strict = lint(api, { strict: true });
  assert.equal(strict.valid, false);
  assert.ok(strict.diagnostics.some(d => d.code === 'API_STATUS_MISSING' && d.severity === 'error'));
});

test('an unknown integration status value is always an error', () => {
  const model = lint(contract.replace('x-integration-status: reuse', 'x-integration-status: legacy'));
  assert.equal(model.valid, false);
  assert.ok(codes(model).includes('API_STATUS_INVALID'));
});

test('English-only or empty operation text is reported as missing Chinese', () => {
  const english = lint(contract.replace('description: 读取单个组件，用于页面初始化展示。', 'description: Reads a widget.'));
  assert.ok(codes(english).includes('API_LANGUAGE'));
  assert.equal(english.stats.integration.languageIssues, 1);
  const param = lint(contract.replace('description: 组件唯一标识。', 'description: Widget id.'));
  assert.ok(codes(param).includes('API_LANGUAGE'));
  const fallback = lint(contract.replace('      summary: 读取组件\n', ''));
  assert.ok(codes(fallback).includes('API_LANGUAGE'));
});

test('schema fields without a Chinese description are reported', () => {
  const model = lint(contract.replace('id: {type: string, description: 组件标识。}', 'id: {type: string}'));
  assert.ok(codes(model).includes('SCHEMA_LANGUAGE'));
});

test('an operation missing from every flow is reported unless exempted with a Chinese reason', () => {
  const missed = lint(contract, { flow: NO_API_FLOW });
  assert.ok(codes(missed).includes('API_NOT_IN_FLOW'));
  assert.equal(missed.stats.integration.uncovered, 1);
  const exempt = lint(contract.replace(STATUS, STATUS + '      x-flow-exempt: 辅助接口，仅在编辑面板中使用\n'), { flow: NO_API_FLOW, strict: true });
  assert.equal(exempt.valid, true, JSON.stringify(exempt.diagnostics));
  assert.equal(exempt.stats.integration.exempt, 1);
  assert.equal(exempt.stats.integration.uncovered, 0);
  const bad = lint(contract.replace(STATUS, STATUS + '      x-flow-exempt: helper only\n'), { flow: NO_API_FLOW });
  assert.ok(codes(bad).includes('API_EXEMPT_REASON'));
});
