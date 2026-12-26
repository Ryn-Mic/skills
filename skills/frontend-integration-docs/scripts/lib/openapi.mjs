import YAML from 'yaml';

export const HTTP_METHODS = Object.freeze(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const canonical = value => JSON.stringify(value, (_, item) => isObject(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

function assertDataTree(value, ancestors = new Set()) {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Non-finite YAML numbers are not JSON-compatible; use a finite numeric contract value.');
  if (!value || typeof value !== 'object') return;
  if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error('OpenAPI YAML must contain JSON-compatible objects, arrays and scalar values.');
  if (ancestors.has(value)) throw new Error('Cyclic YAML aliases are prohibited; express recursive schemas with local $ref strings.');
  const next = new Set(ancestors).add(value);
  for (const child of Object.values(value)) assertDataTree(child, next);
}

function validateMediaTypes(value, report, line, owner) {
  if (value !== undefined && (!Array.isArray(value) || !value.every(item => typeof item === 'string' && item.includes('/')))) report('error', line, `${owner} consumes/produces must be arrays of media type strings.`, 'OPENAPI_MEDIA_TYPES');
}

function validateSecurity(value, report, line) {
  if (value !== undefined && (!Array.isArray(value) || !value.every(item => isObject(item) && Object.values(item).every(scopes => Array.isArray(scopes) && scopes.every(scope => typeof scope === 'string'))))) report('error', line, 'Security must be an array of scheme-to-scope mappings.', 'OPENAPI_SECURITY');
}

/** Resolve a JSON pointer without expanding its target. Recursive schemas stay recursive. */
export function resolveRef(ref, specification) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) throw new Error(`Only embedded local references are supported: ${String(ref)}`);
  let result = specification;
  for (const encoded of ref.slice(2).split('/')) {
    let key;
    try { key = decodeURIComponent(encoded).replace(/~1/g, '/').replace(/~0/g, '~'); }
    catch { throw new Error(`Invalid JSON pointer: ${ref}`); }
    if (!isObject(result) && !Array.isArray(result) || !Object.hasOwn(result, key)) throw new Error(`Unresolved schema/reference: ${ref}`);
    result = result[key];
  }
  return result;
}

export function dereference(value, specification) {
  const seen = new Set();
  while (isObject(value) && value.$ref) {
    if (seen.has(value.$ref)) throw new Error(`Circular non-schema reference: ${value.$ref}`);
    seen.add(value.$ref);
    value = resolveRef(value.$ref, specification);
  }
  return value;
}

function lineOf(fragment, key) {
  const found = fragment.text.split('\n').findIndex(line => line.includes(key));
  return fragment.line + Math.max(0, found);
}

export function validateReferences(value, specification, report, line = 1, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  if (Object.hasOwn(value, '$ref')) {
    try { resolveRef(value.$ref, specification); }
    catch (error) { report('error', line, error.message, 'OPENAPI_REF'); }
  }
  for (const child of Object.values(value)) validateReferences(child, specification, report, line, seen);
}

export function validateSchema(schema, report, line, seen = new WeakSet(), { allowFile = false } = {}) {
  if (typeof schema === 'boolean') return;
  if (!isObject(schema)) { report('error', line, 'Schema must be an object or boolean.', 'SCHEMA_SHAPE'); return; }
  if (seen.has(schema)) return;
  seen.add(schema);
  const knownTypes = ['object', 'array', 'string', 'integer', 'number', 'boolean', 'null'];
  if (schema.type && !(allowFile && schema.type === 'file') && !(Array.isArray(schema.type) ? schema.type : [schema.type]).every(type => knownTypes.includes(type))) report('error', line, 'Schema has an invalid type.', 'SCHEMA_TYPE');
  if (schema.required !== undefined && (!Array.isArray(schema.required) || !schema.required.every(item => typeof item === 'string'))) report('error', line, 'Schema required must be an array of field names.', 'SCHEMA_REQUIRED');
  if (schema.nullable !== undefined && typeof schema.nullable !== 'boolean') report('error', line, 'Schema nullable must be boolean.', 'SCHEMA_NULLABLE');
  if (schema.properties !== undefined) {
    if (!isObject(schema.properties)) report('error', line, 'Schema properties must be an object.', 'SCHEMA_PROPERTIES');
    else for (const child of Object.values(schema.properties)) validateSchema(child, report, line, seen);
  }
  if (schema.items !== undefined) validateSchema(schema.items, report, line, seen);
  if (isObject(schema.additionalProperties)) validateSchema(schema.additionalProperties, report, line, seen);
  for (const keyword of ['oneOf', 'anyOf', 'allOf']) {
    if (schema[keyword] === undefined) continue;
    if (!Array.isArray(schema[keyword]) || !schema[keyword].length) report('error', line, `Schema ${keyword} must be a non-empty array.`, 'SCHEMA_COMPOSITION');
    else for (const child of schema[keyword]) validateSchema(child, report, line, seen);
  }
}

function mergeNamed(target, incoming, report, line, context) {
  if (!isObject(incoming)) { report('error', line, `${context} must be an object.`, 'OPENAPI_SHAPE'); return; }
  for (const [key, value] of Object.entries(incoming)) {
    if (Object.hasOwn(target, key) && canonical(target[key]) !== canonical(value)) report('error', line, `Conflicting embedded definition: ${context}/${key}`, 'OPENAPI_CONFLICT');
    else target[key] = value;
  }
}

/** Merge the complete dependency closure already embedded in Markdown. No IO occurs. */
export function collectOpenApi(fragments, report) {
  const specification = Object.assign(Object.create(null), { paths: Object.create(null), components: Object.create(null), definitions: Object.create(null) });
  const sourceLocations = new WeakMap();
  const indexLocations = (document, parsed, fragment) => {
    const seen = new WeakSet();
    const lineCounter = new YAML.LineCounter();
    lineCounter.addNewLine(0);
    for (const match of fragment.text.matchAll(/\n/g)) lineCounter.addNewLine(match.index + 1);
    const visit = (value, keys) => {
      if (!value || typeof value !== 'object' || seen.has(value)) return;
      seen.add(value);
      let node = document.getIn(keys, true);
      if (YAML.isAlias(node)) node = node.resolve(document);
      if (node?.range) {
        const [start, end] = node.range;
        const line = fragment.line + lineCounter.linePos(start).line - 1;
        const endLine = fragment.line + lineCounter.linePos(Math.max(start, end - 1)).line - 1;
        const pointer = '#/' + keys.map(key => String(key).replace(/~/g, '~0').replace(/\//g, '~1')).join('/');
        sourceLocations.set(value, {line, endLine, pointer});
      }
      for (const [key, child] of Object.entries(value)) visit(child, [...keys, Array.isArray(value) ? Number(key) : key]);
    };
    visit(parsed, []);
  };
  const locations = new Map();
  const pathLocations = new Map();
  const parsedFragments = [];
  for (const fragment of fragments) {
    let parsed;
    try {
      const document = YAML.parseDocument(fragment.text, { uniqueKeys: true, maxAliasCount: 50 });
      if (document.errors.length) throw document.errors[0];
      parsed = document.toJS({ maxAliasCount: 50 });
      assertDataTree(parsed);
      indexLocations(document, parsed, fragment);
    } catch (error) { report('error', fragment.line + (error.linePos?.[0]?.line || 1) - 1, `Invalid OpenAPI YAML/JSON: ${error.message}`, 'OPENAPI_PARSE'); continue; }
    if (!isObject(parsed)) { report('error', fragment.line, 'OpenAPI fragment must be an object.', 'OPENAPI_SHAPE'); continue; }
    parsedFragments.push({ ...fragment, parsed });
    validateMediaTypes(parsed.consumes, report, fragment.line, 'Root');
    validateMediaTypes(parsed.produces, report, fragment.line, 'Root');
    validateSecurity(parsed.security, report, fragment.line);
    if (parsed.openapi && !/^3\./.test(String(parsed.openapi)) || parsed.swagger && String(parsed.swagger) !== '2.0') report('error', fragment.line, 'Supported contracts are OpenAPI 3.x and Swagger 2.0.', 'OPENAPI_VERSION');
    for (const key of ['openapi', 'swagger', 'info', 'servers', 'security', 'host', 'basePath', 'schemes', 'consumes', 'produces']) {
      if (parsed[key] !== undefined && specification[key] === undefined) specification[key] = parsed[key];
    }
    if (parsed.paths !== undefined && !isObject(parsed.paths)) report('error', fragment.line, 'OpenAPI paths must be an object.', 'OPENAPI_PATHS');
    else for (const [path, item] of Object.entries(parsed.paths || {})) {
      const line = lineOf(fragment, path);
      pathLocations.set(path, line);
      if (!path.startsWith('/')) report('error', line, `API path must start with /: ${path}`, 'OPENAPI_PATH');
      if (!isObject(item)) { report('error', line, `Path item must be an object: ${path}`, 'OPENAPI_PATH'); continue; }
      specification.paths[path] ||= Object.create(null);
      for (const [key, value] of Object.entries(item)) {
        if (!HTTP_METHODS.includes(key) && !['$ref', 'parameters', 'summary', 'description', 'servers'].includes(key) && !key.startsWith('x-')) report('error', line, `Unsupported path item field or HTTP method: ${key}`, 'OPENAPI_METHOD');
        if (Object.hasOwn(specification.paths[path], key) && canonical(specification.paths[path][key]) !== canonical(value)) report('error', line, `Conflicting operation/path definition: ${path} ${key}`, 'OPENAPI_CONFLICT');
        else specification.paths[path][key] = value;
        if (HTTP_METHODS.includes(key)) locations.set(`${path}:${key}`, lineOf(fragment, value?.operationId || path));
      }
    }
    if (parsed.components !== undefined) {
      if (!isObject(parsed.components)) report('error', fragment.line, 'OpenAPI components must be an object.', 'OPENAPI_COMPONENTS');
      else for (const [category, definitions] of Object.entries(parsed.components)) {
        specification.components[category] ||= Object.create(null);
        mergeNamed(specification.components[category], definitions, report, fragment.line, `components/${category}`);
      }
    }
    for (const category of ['definitions', 'parameters', 'responses', 'securityDefinitions']) {
      if (parsed[category] === undefined) continue;
      specification[category] ||= Object.create(null);
      mergeNamed(specification[category], parsed[category], report, fragment.line, category);
    }
  }
  const apis = [];
  const ids = new Set();
  const resolve = (value, line) => {
    try { return dereference(value, specification); }
    catch (error) { report('error', line, error.message, 'OPENAPI_REF'); return {}; }
  };
  for (const [path, rawItem] of Object.entries(specification.paths)) {
    const item = resolve(rawItem, 1);
    if (!isObject(item)) { report('error', 1, `Path item reference must resolve to an object: ${path}`, 'OPENAPI_PATH'); continue; }
    for (const [method, operation] of Object.entries(item)) {
      if (!HTTP_METHODS.includes(method)) continue;
      const line = locations.get(`${path}:${method}`) || pathLocations.get(path) || 1;
      if (!isObject(operation)) { report('error', line, `${method.toUpperCase()} ${path} must be an operation object.`, 'OPENAPI_OPERATION'); continue; }
      for (const key of ['summary', 'description']) if (operation[key] !== undefined && typeof operation[key] !== 'string') report('error', line, `Operation ${key} must be a string.`, 'OPENAPI_OPERATION');
      validateMediaTypes(operation.consumes, report, line, 'Operation');
      validateMediaTypes(operation.produces, report, line, 'Operation');
      validateSecurity(operation.security, report, line);
      const id = operation.operationId;
      if (typeof id !== 'string' || !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(id)) report('error', line, `${method.toUpperCase()} ${path} needs a stable operationId (letters, digits, underscore, dot or hyphen).`, 'OPERATION_ID');
      else if (ids.has(id)) report('error', line, `Duplicate operationId: ${id}`, 'OPERATION_DUPLICATE');
      else ids.add(id);
      const parameters = new Map();
      for (const [owner, list] of [['path', item.parameters], ['operation', operation.parameters]]) {
        if (list !== undefined && !Array.isArray(list)) { report('error', line, `${owner} parameters must be an array.`, 'OPENAPI_PARAMETERS'); continue; }
        for (const rawParameter of list || []) {
          const parameter = resolve(rawParameter, line);
          if (!isObject(parameter) || typeof parameter.name !== 'string' || !['path', 'query', 'header', 'cookie', 'body', 'formData'].includes(parameter.in)) { report('error', line, 'Parameter requires name and a valid in location.', 'OPENAPI_PARAMETER'); continue; }
          if (parameter.in === 'path' && parameter.required !== true) report('error', line, `Path parameter ${parameter.name} must be required.`, 'OPENAPI_PATH_PARAMETER');
          if (parameter.required !== undefined && typeof parameter.required !== 'boolean') report('error', line, `Parameter ${parameter.name} required must be boolean.`, 'OPENAPI_PARAMETER');
          if (!parameter.schema && !parameter.type && parameter.in !== 'body' && !parameter.content) report('error', line, `Parameter ${parameter.name} requires schema, type or content.`, 'OPENAPI_PARAMETER_SCHEMA');
          if (parameter.schema) validateSchema(parameter.schema, report, line);
          parameters.set(`${parameter.in}:${parameter.name}`, parameter);
        }
      }
      for (const match of path.matchAll(/\{([^}]+)\}/g)) if (!parameters.has(`path:${match[1]}`)) report('error', line, `Missing path parameter definition: ${match[1]}`, 'OPENAPI_PATH_PARAMETER');
      let requestBody = operation.requestBody;
      const body = [...parameters.values()].find(parameter => parameter.in === 'body');
      if (!requestBody && body) requestBody = { required: body.required, description: body.description, content: { [operation.consumes?.[0] || specification.consumes?.[0] || 'application/json']: { schema: body.schema } } };
      if (requestBody !== undefined) {
        requestBody = resolve(requestBody, line);
        if (!isObject(requestBody) || !isObject(requestBody.content) || !Object.keys(requestBody.content).length) report('error', line, 'Request body needs a non-empty content map.', 'OPENAPI_REQUEST_BODY');
        if (requestBody?.required !== undefined && typeof requestBody.required !== 'boolean') report('error', line, 'Request body required must be boolean.', 'OPENAPI_REQUEST_BODY');
        for (const media of Object.values(requestBody?.content || {})) {
          if (!isObject(media) || !Object.hasOwn(media, 'schema')) report('error', line, 'Request content needs a schema.', 'OPENAPI_REQUEST_SCHEMA');
          else validateSchema(media.schema, report, line);
        }
      }
      if (!isObject(operation.responses) || !Object.keys(operation.responses).length) report('error', line, 'Operation requires a non-empty responses map.', 'OPENAPI_RESPONSES');
      const responses = Object.create(null);
      for (const [status, rawResponse] of Object.entries(operation.responses || {})) {
        if (!/^(?:[1-5][0-9Xx]{2}|default)$/.test(status)) report('error', line, `Invalid response status: ${status}`, 'OPENAPI_RESPONSE_STATUS');
        const response = resolve(rawResponse, line);
        if (!isObject(response)) { report('error', line, `Response ${status} must be an object.`, 'OPENAPI_RESPONSE'); continue; }
        if (typeof response.description !== 'string') report('error', line, `Response ${status} requires a description.`, 'OPENAPI_RESPONSE');
        const normalized = { ...response };
        if (!response.content && (Object.hasOwn(response, 'schema') || isObject(response.examples))) {
          const declared = operation.produces || specification.produces || ['application/json'];
          const mediaTypes = new Set([...(Array.isArray(declared) ? declared : ['application/json']), ...Object.keys(response.examples || {})]);
          normalized.content = Object.fromEntries([...mediaTypes].map(mediaType => [mediaType, {
            // Swagger 2 declares binary downloads with the legal `file` type.
            // Normalize only its response representation for the shared JSON
            // Schema viewer; keep the embedded source contract unchanged.
            ...(Object.hasOwn(response, 'schema') ? { schema: specification.swagger === '2.0' && response.schema?.type === 'file' ? { ...response.schema, type: 'string', format: 'binary' } : response.schema } : {}),
            ...(response.examples && Object.hasOwn(response.examples, mediaType) ? { example: response.examples[mediaType] } : {}),
          }]));
        }
        if (normalized.content !== undefined && !isObject(normalized.content)) report('error', line, `Response ${status} content must be an object.`, 'OPENAPI_RESPONSE');
        // Swagger 2 permits file only as the response's top-level schema type.
        // Recursive schema checks deliberately do not inherit this exception.
        const allowFile = String(specification.swagger) === '2.0' && !specification.openapi && !response.content && Object.hasOwn(response, 'schema');
        for (const media of Object.values(normalized.content || {})) if (isObject(media) && Object.hasOwn(media, 'schema')) validateSchema(media.schema, report, line, new WeakSet(), { allowFile });
        responses[status] = normalized;
      }
      apis.push({ ...operation, security: operation.security ?? specification.security, operationId: id, path, method, summary: operation.summary || id || path, description: operation.description || '', declared: { summary: operation.summary, description: operation.description }, parameters: [...parameters.values()].filter(parameter => parameter.in !== 'body'), requestBody, responses, line, sourceLocation: sourceLocations.get(operation) });
    }
  }
  for (const fragment of parsedFragments) {
    const referenceReport = (severity, line, message, code) => {
      const ref = message.match(/(#\/\S+|(?:https?:|\.\/)[^\s]+)/)?.[1];
      report(severity, ref ? lineOf(fragment, ref) : line, message, code);
    };
    validateReferences(fragment.parsed, specification, referenceReport, fragment.line);
  }
  for (const schema of Object.values(specification.components.schemas || {})) validateSchema(schema, report, fragments[0]?.line || 1);
  for (const schema of Object.values(specification.definitions)) validateSchema(schema, report, fragments[0]?.line || 1);
  return { specification, apis };
}
