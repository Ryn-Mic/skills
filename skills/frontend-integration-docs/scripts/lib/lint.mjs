import { STATUS_RULES, statusOf } from './status-rules.mjs';

/**
 * 联调质量门禁：结构解析通过后运行，检查前端读者真正需要的三件事。
 * 1. 每个接口声明联调状态（复用 / 新增 / 改造 / 待确认）。
 * 2. 接口、参数、响应与 Schema 字段的说明必须是中文，不能只留英文或空白。
 * 3. 每个接口都出现在某个功能流程图的 API 节点里，或显式写明中文豁免原因。
 * 警告在严格模式下升级为错误。
 */
const HAN = /[一-鿿]/;
const hasHan = value => typeof value === 'string' && HAN.test(value);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const brief = names => names.length > 6 ? `${names.slice(0, 6).join('、')} 等 ${names.length} 项` : names.join('、');

/** 只看 Schema 自身及组合关键字中的直接字段，不递归进入字段值，避免整棵树的噪声一次性抛出。 */
function propertiesOf(schema, seen = new Set()) {
  if (!isObject(schema) || seen.has(schema)) return [];
  seen.add(schema);
  const own = isObject(schema.properties) ? Object.entries(schema.properties) : [];
  const composed = ['allOf', 'oneOf', 'anyOf'].flatMap(key => Array.isArray(schema[key]) ? schema[key].flatMap(item => propertiesOf(item, seen)) : []);
  return [...own, ...composed];
}

export function lintIntegration(model, report) {
  const { apis = [], flows = [], specification = {} } = model;
  const keys = [...STATUS_RULES.order, 'unset'];
  const summary = { apis: apis.length, flows: flows.length, inFlow: 0, exempt: 0, uncovered: 0, languageIssues: 0, status: Object.fromEntries(keys.map(key => [key, 0])) };
  if (!apis.length) return summary;
  const fallbackLine = apis[0]?.line || 1;
  const drawn = new Set(flows.flatMap(flow => flow.nodes.filter(node => node.type === 'api').map(node => node.operationId)));
  if (!flows.length) report('warning', fallbackLine, '文档没有任何业务流程图。联调文档按功能流程驱动：每个功能先画流程，再标出每一步调用的接口。', 'FLOW_MISSING');
  for (const api of apis) {
    const line = api.line || fallbackLine;
    const label = `${String(api.method).toUpperCase()} ${api.path}（${api.operationId}）`;

    const raw = api[STATUS_RULES.extension];
    const status = statusOf(api);
    if (raw === undefined) report('warning', line, `${label} 缺少 ${STATUS_RULES.extension}：请标注 reuse（复用已有）、new（新增）、changed（改造）或 pending（待确认）。`, 'API_STATUS_MISSING');
    else if (!status) report('error', line, `${label} 的 ${STATUS_RULES.extension} 取值无效：${JSON.stringify(raw)}。可选值：${STATUS_RULES.order.join('、')}。`, 'API_STATUS_INVALID');
    summary.status[status || 'unset'] += 1;

    const missing = [];
    if (!hasHan(api.declared?.summary)) missing.push('summary');
    if (!hasHan(api.declared?.description)) missing.push('description');
    for (const parameter of api.parameters || []) if (!hasHan(parameter.description)) missing.push(`参数 ${parameter.name}`);
    for (const [code, response] of Object.entries(api.responses || {})) if (!hasHan(response?.description)) missing.push(`响应 ${code}`);
    if (missing.length) {
      summary.languageIssues += 1;
      report('warning', line, `${label} 的说明缺少中文：${brief(missing)}。字段名保留英文，说明必须用前端读得懂的中文，不能只贴 Schema。`, 'API_LANGUAGE');
    }

    const exempt = api[STATUS_RULES.exemptExtension];
    if (drawn.has(api.operationId)) summary.inFlow += 1;
    else if (exempt !== undefined && hasHan(exempt)) summary.exempt += 1;
    else {
      summary.uncovered += 1;
      if (exempt !== undefined) report('warning', line, `${label} 的 ${STATUS_RULES.exemptExtension} 必须写明中文原因。`, 'API_EXEMPT_REASON');
      else report('warning', line, `${label} 没有出现在任何业务流程图的 API 节点中。请画进对应功能的流程；确实不需要画时，用 ${STATUS_RULES.exemptExtension} 写明中文原因。`, 'API_NOT_IN_FLOW');
    }
  }

  const schemas = { ...(specification.components?.schemas || {}), ...(specification.definitions || {}) };
  for (const [name, schema] of Object.entries(schemas)) {
    const missing = propertiesOf(schema).filter(([, property]) => isObject(property) && !property.$ref && !hasHan(property.description)).map(([field]) => field);
    if (!missing.length) continue;
    summary.languageIssues += 1;
    report('warning', fallbackLine, `Schema ${name} 的字段说明缺少中文：${brief(missing)}。`, 'SCHEMA_LANGUAGE');
  }
  return summary;
}

/** 在解析结果上追加质量门禁诊断，并同步 valid、警告数与统计。 */
export function applyIntegrationLint(model, { file = 'input.md', strict = false } = {}) {
  const report = (severity, line, message, code) => model.diagnostics.push({ severity: strict && severity === 'warning' ? 'error' : severity, file, line: Math.max(1, line), column: 1, message, code });
  model.stats.integration = lintIntegration(model, report);
  model.stats.warnings = model.diagnostics.filter(diagnostic => diagnostic.severity === 'warning').length;
  model.valid = !model.diagnostics.some(diagnostic => diagnostic.severity === 'error');
  return model;
}
