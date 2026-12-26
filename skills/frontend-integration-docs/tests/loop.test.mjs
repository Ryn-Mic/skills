import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFlow } from '../scripts/lib/flow.mjs';
import { renderFlow } from '../scripts/lib/flow-renderer.mjs';

const apis = [{operationId: 'readState', method: 'get', path: '/states', summary: '读取最新状态', 'x-integration-status': 'reuse'}];
const parse = source => {
  const diagnostics = [];
  const flow = parseFlow(source, {operationIds: new Set(['readState']), report: (...args) => diagnostics.push(args)});
  return {flow, diagnostics};
};

test('double brackets mark repeatable API and business nodes without changing API identity', () => {
  const {flow, diagnostics} = parse('flowchart LR\nA[["API: readState"]]\nB[["逐项处理"]]\nA --> B');
  assert.equal(diagnostics.length, 0);
  assert.equal(flow.nodes[0].type, 'api');
  assert.equal(flow.nodes[0].operationId, 'readState');
  assert.equal(flow.nodes[0].repeatable, true);
  assert.equal(flow.nodes[1].type, 'loop');
  assert.equal(flow.nodes[1].repeatable, true);
  const html = renderFlow(flow, apis);
  assert.match(html, /data-repeatable="true"/);
  assert.match(html, /循环调用/);
  assert.match(html, /循环执行/);
  assert.match(html, /flow-repeatable/);
  assert.match(html, /status-reuse/);
  assert.equal((html.match(/data-operation-id="readState"/g) || []).length, 1);
});

test('cyclic back edges and self-loops remain visible with the original arrow direction', () => {
  for (const source of [
    'flowchart LR\nA[["API: readState"]]\nD{"是否继续？"}\nF((完成))\nA --> D\nD -->|继续| A\nD -->|结束| F',
    'flowchart LR\nA[["API: readState"]]\nF((完成))\nA -->|再次读取| A\nA --> F',
  ]) {
    const {flow, diagnostics} = parse(source);
    assert.equal(diagnostics.length, 0);
    const html = renderFlow(flow, apis);
    assert.match(html, /class="flow-edge flow-edge-loop"/);
    assert.match(html, /data-to="A"/);
    assert.equal((html.match(/<g class="flow-edge(?: flow-edge-loop)?"/g) || []).length, flow.edges.length);
    assert.doesNotMatch(html, /NaN|Infinity/);
    assert.match(html, /marker-end="url\(#arrow-0-loop\)"/);
  }
});

test('repeatable syntax does not relax API references, conflicting declarations or unordered groups', () => {
  for (const source of [
    'flowchart LR\nA[["API: missing"]]',
    'flowchart LR\nA[["API: readState"]]\nA["API: readState"]',
    'flowchart LR\nsubgraph G["并行业务处理 · 无先后顺序"]\nA[["API: readState"]]\nB{{"其他事项"}}\nend',
  ]) assert.ok(parse(source).diagnostics.some(item => item[0] === 'error'), source);
});
