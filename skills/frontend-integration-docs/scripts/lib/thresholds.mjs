/** Shared display policy. A more restrictive limit always wins. */
export const THRESHOLDS = Object.freeze({
  code: Object.freeze({ inlineLines: 12, inlineCharacters: 800, modalLines: 40, modalCharacters: 3000, previewLines: 8 }),
  text: Object.freeze({ inlineCharacters: 300, modalCharacters: 1200 }),
  schema: Object.freeze({ inlineFields: 8, inlineDepth: 2, modalFields: 25, modalDepth: 5 }),
});

export function classifyCode(text) {
  const characters = String(text).length;
  const lines = String(text).replace(/\n$/, '').split('\n').length;
  const limits = THRESHOLDS.code;
  if (lines > limits.modalLines || characters > limits.modalCharacters) return 'modal';
  if (lines <= limits.inlineLines && characters <= limits.inlineCharacters) return 'inline';
  return 'collapse';
}

export function classifyText(text) {
  const size = String(text).length;
  return size > THRESHOLDS.text.modalCharacters ? 'modal' : size > THRESHOLDS.text.inlineCharacters ? 'collapse' : 'inline';
}

function localReference(ref, specification) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return undefined;
  let result = specification;
  for (const part of ref.slice(2).split('/')) {
    const key = decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~');
    if (!result || typeof result !== 'object' || !Object.hasOwn(result, key)) return undefined;
    result = result[key];
  }
  return result;
}

/** Count rendered fields, not string lengths. Ref cycles terminate at the link. */
export function schemaStats(schema, specification = {}) {
  let fields = 0;
  let depth = 0;
  const walk = (value, currentDepth, ancestors) => {
    if (!value || typeof value !== 'object' || ancestors.has(value)) return;
    depth = Math.max(depth, currentDepth);
    const next = new Set(ancestors).add(value);
    if (value.$ref) walk(localReference(value.$ref, specification), currentDepth, next);
    for (const child of Object.values(value.properties || {})) {
      fields += 1;
      walk(child, currentDepth + 1, next);
    }
    if (value.items && typeof value.items === 'object') walk(value.items, currentDepth + 1, next);
    if (value.additionalProperties && typeof value.additionalProperties === 'object') walk(value.additionalProperties, currentDepth + 1, next);
    for (const composition of ['oneOf', 'anyOf', 'allOf']) {
      for (const child of value[composition] || []) walk(child, currentDepth, next);
    }
  };
  walk(schema, 0, new Set());
  return { fields, depth };
}

export function classifySchema(schema, specification = {}) {
  const { fields, depth } = schemaStats(schema, specification);
  const limits = THRESHOLDS.schema;
  if (fields > limits.modalFields || depth >= limits.modalDepth) return 'modal';
  if (fields <= limits.inlineFields && depth <= limits.inlineDepth) return 'inline';
  return 'collapse';
}
