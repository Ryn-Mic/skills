import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCode, classifyText, classifySchema, schemaStats, THRESHOLDS } from '../scripts/lib/thresholds.mjs';

const fields = count => ({ type: 'object', properties: Object.fromEntries(Array.from({ length: count }, (_, index) => [`field${index}`, { type: 'string' }])) });
const nested = depth => depth ? { type: 'object', properties: { child: nested(depth - 1) } } : { type: 'string' };

test('code thresholds respect both exact boundaries and the stricter presentation', () => {
  assert.equal(classifyCode(Array(12).fill('line').join('\n')), 'inline');
  assert.equal(classifyCode(Array(13).fill('line').join('\n')), 'collapse');
  assert.equal(classifyCode(Array(40).fill('line').join('\n')), 'collapse');
  assert.equal(classifyCode(Array(41).fill('line').join('\n')), 'modal');
  assert.equal(classifyCode('a'.repeat(800)), 'inline');
  assert.equal(classifyCode('a'.repeat(801)), 'collapse');
  assert.equal(classifyCode('a'.repeat(3000)), 'collapse');
  assert.equal(classifyCode('a'.repeat(3001)), 'modal');
  assert.equal(classifyCode(Array(12).fill('a'.repeat(300)).join('\n')), 'modal');
  assert.equal(THRESHOLDS.code.previewLines, 8);
  assert.equal(Object.isFrozen(THRESHOLDS.code), true);
});

test('text thresholds are inclusive at 300 and 1200 characters', () => {
  assert.equal(classifyText('a'.repeat(300)), 'inline');
  assert.equal(classifyText('a'.repeat(301)), 'collapse');
  assert.equal(classifyText('a'.repeat(1200)), 'collapse');
  assert.equal(classifyText('a'.repeat(1201)), 'modal');
});

test('schema count and depth thresholds use the stricter policy', () => {
  assert.deepEqual(schemaStats(fields(8)), { fields: 8, depth: 1 });
  assert.equal(classifySchema(fields(8)), 'inline');
  assert.equal(classifySchema(fields(9)), 'collapse');
  assert.equal(classifySchema(fields(25)), 'collapse');
  assert.equal(classifySchema(fields(26)), 'modal');
  assert.equal(classifySchema(nested(2)), 'inline');
  assert.equal(classifySchema(nested(3)), 'collapse');
  assert.equal(classifySchema(nested(4)), 'collapse');
  assert.equal(classifySchema(nested(5)), 'modal');
});

test('schema compositions and array items contribute fields and nesting', () => {
  const schema = { allOf: [fields(3), { type: 'object', properties: { rows: { type: 'array', items: fields(6) } } }], nullable: true };
  assert.deepEqual(schemaStats(schema), { fields: 10, depth: 3 });
  assert.equal(classifySchema(schema), 'collapse');
  assert.deepEqual(schemaStats({ oneOf: [fields(2)], anyOf: [fields(2)] }), { fields: 4, depth: 1 });
});

test('recursive local refs terminate safely while preserving useful field counts', () => {
  const specification = { components: { schemas: { Node: { type: 'object', properties: { id: { type: 'string' }, parent: { $ref: '#/components/schemas/Node' } } } } } };
  const schema = { $ref: '#/components/schemas/Node' };
  assert.deepEqual(schemaStats(schema, specification), { fields: 2, depth: 1 });
  assert.equal(classifySchema(schema, specification), 'inline');
});
