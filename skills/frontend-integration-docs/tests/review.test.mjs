import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { parseDocument } from '../scripts/lib/document.mjs';
import { renderDocument } from '../scripts/lib/render.mjs';
import { fixture } from './fixtures.mjs';

test('special schema field names survive offline HTML serialization and browser-side reference resolution', async () => {
  const api = `paths:
  /api/widgets:
    get:
      operationId: getWidget
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema: {$ref: '#/components/schemas/constructor'}
components:
  schemas:
    constructor:
      type: object
      required: [constructor]
      properties:
        constructor: {type: string, description: Constructor field}
        prototype: {type: boolean}
        __proto__: {$ref: '#/components/schemas/__proto__'}
    __proto__: {type: string, enum: [safe]}`;
  const model = parseDocument(fixture({ api: `${api}\n` }), { strict: true });
  assert.equal(model.valid, true, JSON.stringify(model.diagnostics));
  const html = await renderDocument(model);
  const embedded = html.match(/<script type="application\/json" id="document-data">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(embedded);
  const data = JSON.parse(embedded);
  assert.equal(Object.hasOwn(data.specification.components.schemas, '__proto__'), true);
  assert.equal(data.specification.components.schemas.constructor.properties.constructor.type, 'string');
  const runtime = (await Promise.all(['runtime-core.js', 'runtime-schema.js'].map(file => readFile(new URL(`../assets/renderer/components/${file}`, import.meta.url), 'utf8')))).join('\n');
  const sandbox = { document: { getElementById: () => ({ textContent: embedded }) } };
  runInNewContext(`${runtime}\nglobalThis.result = resolveSchemaRef('#/components/schemas/__proto__');\nglobalThis.field = resolveSchemaRef('#/components/schemas/constructor/properties/constructor');`, sandbox);
  assert.equal(sandbox.result.type, 'string');
  assert.equal(sandbox.result.enum[0], 'safe');
  assert.equal(sandbox.field.description, 'Constructor field');
  assert.equal(Object.prototype.safe, undefined);
});
