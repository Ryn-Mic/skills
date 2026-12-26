import MarkdownIt from 'markdown-it';
import YAML from 'yaml';
import { collectOpenApi, validateReferences, validateSchema } from './openapi.mjs';
import { parseFlow } from './flow.mjs';

export const markdown = new MarkdownIt({ html: false, linkify: false, typographer: false });
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function headingText(token) {
  return (token.children || []).filter(child => !['html_inline', 'image'].includes(child.type)).map(child => child.content || '').join('').trim();
}

/** Only explicit endpoint headings are rejected; narrative workflow headings remain valid. */
function isOperationHeading(text, api) {
  const label = text.trim().replace(/^(?:\d+(?:\.\d+)*[.、)）]?\s+)(?=\S)/u, '').replace(/^接口\s*[:：]?\s*/u, '');
  const match = label.match(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE)\s+(\S+)(?:\s+(.+))?$/i);
  if (!match || match[1].toLowerCase() !== api.method || match[2] !== api.path) return false;
  const suffix = (match[3] || '').replace(/^[-—–:：|]\s*/u, '').trim();
  return !suffix || suffix === api.summary || suffix === api.operationId;
}

export function parseDocument(source, { file = null, strict = false } = {}) {
  const sourcePath = file;
  file ||= 'input.md';
  source = String(source);
  const diagnostics = [];
  const report = (severity, line, message, code) => diagnostics.push({ severity: strict && severity === 'warning' ? 'error' : severity, file, line: Math.max(1, line), column: 1, message, code });
  let body = source.replace(/^\uFEFF/, '');
  let offset = 0;
  let frontmatter = {};
  if (/^---\s*\r?\n/.test(body)) {
    const lines = body.split('\n');
    const closing = lines.findIndex((text, index) => index > 0 && /^---\s*$/.test(text.trimEnd()));
    if (closing < 0) report('error', 1, 'Frontmatter is missing its closing --- delimiter.', 'FRONTMATTER_PARSE');
    else {
      try {
        const document = YAML.parseDocument(lines.slice(1, closing).join('\n'), { uniqueKeys: true });
        if (document.errors.length) throw document.errors[0];
        const value = document.toJS({ maxAliasCount: 50 });
        if (!isObject(value)) throw new Error('Frontmatter must be a YAML mapping.');
        frontmatter = value;
      } catch (error) { report('error', 1 + (error.linePos?.[0]?.line || 1), `Invalid frontmatter: ${error.message}`, 'FRONTMATTER_PARSE'); }
      offset = closing + 1;
      body = lines.slice(offset).join('\n');
    }
  } else report('error', 1, 'Document must begin with YAML frontmatter.', 'FRONTMATTER_MISSING');
  for (const key of ['title', 'version', 'module', 'description']) {
    if (frontmatter[key] === undefined || frontmatter[key] === null || !String(frontmatter[key]).trim() || !['string', 'number'].includes(typeof frontmatter[key])) report('error', 1, `Frontmatter requires a non-empty ${key}.`, 'FRONTMATTER_REQUIRED');
  }
  const tokens = markdown.parse(body, {});
  const headings = [];
  const counts = new Map();
  const usedIds = new Set();
  let previous = 0;
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.map) token.map = token.map.map(value => value + offset);
    if (token.type !== 'heading_open') continue;
    const level = Number(token.tag.slice(1));
    const text = headingText(tokens[index + 1]);
    const line = (token.map?.[0] || 0) + 1;
    if (level > previous + 1) report('error', line, `Heading jumps from H${previous} to H${level}.`, 'HEADING_LEVEL');
    previous = level;
    const slug = text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-') || 'section';
    let occurrence = counts.get(slug) || 0;
    let id = occurrence ? `${slug}-${occurrence + 1}` : slug;
    while (usedIds.has(id)) { occurrence += 1; id = `${slug}-${occurrence + 1}`; }
    counts.set(slug, occurrence + 1);
    usedIds.add(id);
    token.attrSet('id', id);
    headings.push({ level, text, id, line });
  }
  if (headings.filter(heading => heading.level === 1).length !== 1) report('error', 1, 'Document must contain exactly one H1 heading.', 'HEADING_H1');
  const fragments = [];
  const flowBlocks = [];
  const jsonBlocks = [];
  for (const token of tokens) {
    if (token.type !== 'fence') continue;
    const language = token.info.trim().toLowerCase();
    const line = (token.map?.[0] || 0) + 2;
    const block = { text: token.content, line, token };
    if (language === 'openapi' || language === 'swagger') fragments.push(block);
    else if (language === 'mermaid') flowBlocks.push(block);
    else if (['json', 'jsonschema', 'json-schema', 'schema'].includes(language)) jsonBlocks.push({ ...block, language });
  }
  const { apis, specification } = collectOpenApi(fragments, report);
  for (const heading of headings) {
    if (apis.some(api => isOperationHeading(heading.text, api))) report('error', heading.line, '接口不要单独标题；将字段/说明/示例写入对应 OpenAPI，集中在接口说明展示。', 'API_OPERATION_HEADING');
  }
  if (!apis.length) report('warning', 1, 'No embedded API operations were found.', 'NO_API');
  for (const block of jsonBlocks) {
    try {
      const parsed = JSON.parse(block.text);
      if (block.language !== 'json') {
        validateSchema(parsed, report, block.line);
        validateReferences(parsed, specification, report, block.line);
      }
    } catch (error) { report('error', block.line, `Invalid JSON block: ${error.message}`, 'JSON_PARSE'); }
  }
  const operationIds = new Set(apis.map(api => api.operationId));
  const flows = flowBlocks.map(block => parseFlow(block.text, { line: block.line, report, operationIds }));
  const warnings = diagnostics.filter(diagnostic => diagnostic.severity === 'warning').length;
  return {
    source, sourcePath, frontmatter, tokens, headings, apis, flows, specification, diagnostics,
    valid: !diagnostics.some(diagnostic => diagnostic.severity === 'error'),
    stats: { apis: apis.length, nodes: flows.reduce((sum, flow) => sum + flow.nodes.length, 0), schemas: Object.keys(specification.components.schemas || {}).length + Object.keys(specification.definitions).length + jsonBlocks.filter(block => block.language !== 'json').length, warnings },
  };
}
