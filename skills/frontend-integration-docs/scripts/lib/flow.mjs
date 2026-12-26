import { FLOW_RULES } from './flow-rules.mjs';

const ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const GROUP_LABEL = '并行业务处理 · 无先后顺序';
const HTML = /<\s*\/?[A-Za-z!][^>]*>/;

function unquote(text) {
  const value = text.trim();
  if (value.startsWith('"') && value.endsWith('"')) {
    try { return JSON.parse(value); } catch { throw new Error('Invalid quoted node label. Use JSON-compatible double quotes.'); }
  }
  if (!value || /["\[\]{}()]/.test(value)) throw new Error('Invalid node label. Quote labels using double quotes.');
  return value;
}

/** A deliberately bounded Mermaid dialect, parsed into our own SVG-independent AST. */
export function parseFlow(text, { line = 1, report = () => {}, operationIds = new Set() } = {}) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const flow = { direction: FLOW_RULES.direction, nodes: [], edges: [], groups: [], line };
  const nodes = new Map();
  const groups = new Map();
  let currentGroup;
  let sawHeader = false;
  const error = (at, message, code = 'FLOW_SYNTAX') => report('error', at, message, code);
  const endpoint = (source, at) => {
    source = source.trim();
    if (ID.test(source)) return source;
    const match = source.match(/^([A-Za-z_][A-Za-z0-9_-]*)(\(\([\s\S]*\)\)|\{\{[\s\S]*\}\}|\{[\s\S]*\}|\[\[[\s\S]*\]\]|\[[\s\S]*\])$/);
    if (!match) throw new Error(`Unsupported node or endpoint: ${source}`);
    const [, id, shape] = match;
    const repeatable = shape.startsWith('[[');
    const type = shape.startsWith('((') ? 'terminal' : shape.startsWith('{{') ? 'parallel' : shape.startsWith('{') ? 'decision' : repeatable ? 'loop' : 'business';
    const inset = type === 'terminal' || type === 'parallel' || repeatable ? 2 : 1;
    const label = unquote(shape.slice(inset, -inset));
    if (HTML.test(label) || /javascript:|data:/i.test(label)) throw new Error('HTML and external/script resources are prohibited in flow labels.');
    const node = { id, type, label, line: at };
    if (repeatable) node.repeatable = true;
    if (currentGroup) node.group = currentGroup.id;
    if (/^API\s*:/i.test(label)) {
      if (!['business', 'loop'].includes(type) || currentGroup) throw new Error('API bindings are permitted only on rectangular API nodes outside parallel groups.');
      node.type = 'api';
      node.operationId = label.replace(/^API\s*:\s*/i, '').trim();
      if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(node.operationId)) throw new Error('API node requires one operationId after API:.');
    } else if (/^ERROR\s*:/i.test(label)) {
      if (type !== 'business') throw new Error('ERROR nodes must use rectangular brackets.');
      node.type = 'error';
      node.label = label.replace(/^ERROR\s*:\s*/i, '').trim();
    }
    if (currentGroup && node.type !== 'parallel') throw new Error('Parallel groups accept only unbound hexagonal business nodes.');
    if (!currentGroup && node.type === 'parallel') throw new Error('Hexagonal parallel nodes must belong to a parallel subgraph.');
    if (groups.has(id)) throw new Error(`Node ID conflicts with group: ${id}`);
    if (nodes.has(id)) {
      const previous = nodes.get(id);
      if (previous.type !== node.type || previous.label !== node.label || previous.group !== node.group || previous.repeatable !== node.repeatable) throw new Error(`Conflicting node declaration: ${id}`);
    } else {
      nodes.set(id, node);
      flow.nodes.push(node);
      if (currentGroup) currentGroup.nodeIds.push(id);
    }
    return id;
  };
  for (const [index, original] of lines.entries()) {
    const at = line + index;
    const statement = original.trim();
    if (!statement || statement.startsWith('%%') && !statement.startsWith('%%{')) continue;
    if (!sawHeader) {
      const header = statement.match(/^flowchart\s+(TD|TB|LR)$/);
      if (!header) { error(at, 'Flow must begin with flowchart LR; legacy TD/TB headers are accepted and normalized to LR.', 'FLOW_DIRECTION'); sawHeader = true; continue; }
      // Input direction is compatibility syntax only. Layout is a renderer policy.
      flow.direction = FLOW_RULES.direction;
      sawHeader = true;
      continue;
    }
    if (/^(?:click|style|classDef|class|linkStyle|direction|accTitle|accDescr)\b|%%\{|;/.test(statement) || HTML.test(statement)) { error(at, 'Unsupported Mermaid directive, styling, HTML or statement separator.'); continue; }
    if (statement.startsWith('subgraph ')) {
      if (currentGroup) { error(at, 'Nested parallel groups are not supported.', 'FLOW_GROUP'); continue; }
      const group = statement.match(/^subgraph\s+([A-Za-z_][A-Za-z0-9_-]*)\["([^"]+)"\]$/);
      if (!group || group[2] !== GROUP_LABEL) { error(at, `Parallel group syntax is subgraph ID["${GROUP_LABEL}"].`, 'FLOW_GROUP'); continue; }
      if (groups.has(group[1]) || nodes.has(group[1])) { error(at, `Duplicate group ID: ${group[1]}`, 'FLOW_GROUP'); continue; }
      currentGroup = { id: group[1], label: group[2], nodeIds: [], line: at };
      groups.set(currentGroup.id, currentGroup);
      flow.groups.push(currentGroup);
      continue;
    }
    if (statement === 'end') {
      if (!currentGroup) error(at, 'Unmatched subgraph end.', 'FLOW_GROUP');
      else if (currentGroup.nodeIds.length < 2) error(at, 'A parallel group needs at least two peer business nodes.', 'FLOW_GROUP');
      currentGroup = undefined;
      continue;
    }
    try {
      if (statement.includes('-->')) {
        if (currentGroup) throw new Error('No directed edges are allowed inside parallel groups. Connect the group ID from the main flow.');
        const edge = statement.match(/^(.+?)\s*-->\s*(?:\|([^|]+)\|\s*)?(.+)$/);
        if (!edge || edge[3].includes('-->')) throw new Error('Use one directed edge per line: A -->|condition| B.');
        const from = endpoint(edge[1], at);
        const to = endpoint(edge[3], at);
        const label = edge[2]?.trim() || '';
        if (HTML.test(label)) throw new Error('HTML is prohibited in edge labels.');
        flow.edges.push({ from, to, label, line: at });
      } else {
        if (ID.test(statement)) throw new Error('Standalone nodes need an explicit shape and label.');
        endpoint(statement, at);
      }
    } catch (cause) { error(at, cause.message, currentGroup ? 'FLOW_PARALLEL' : 'FLOW_SYNTAX'); }
  }
  if (!sawHeader) error(line, 'Flowchart is empty.', 'FLOW_DIRECTION');
  if (currentGroup) error(currentGroup.line, `Unclosed parallel group: ${currentGroup.id}`, 'FLOW_GROUP');
  if (!flow.nodes.length) error(line, 'Flowchart needs at least one declared node.', 'FLOW_EMPTY');
  for (const node of flow.nodes) {
    if (node.type === 'api' && !operationIds.has(node.operationId)) error(node.line, `API node ${node.id} references missing operationId: ${node.operationId}`, 'FLOW_API_REFERENCE');
  }
  for (const edge of flow.edges) {
    for (const id of [edge.from, edge.to]) {
      if (!nodes.has(id) && !groups.has(id)) error(edge.line, `Undeclared flow endpoint: ${id}`, 'FLOW_ENDPOINT');
      if (nodes.get(id)?.group) error(edge.line, `Parallel member ${id} cannot have edges; connect group ${nodes.get(id).group}.`, 'FLOW_PARALLEL_EDGE');
    }
    if (nodes.get(edge.from)?.type === 'decision' && !edge.label) error(edge.line, `Decision ${edge.from} requires a label on every outgoing edge.`, 'FLOW_DECISION_LABEL');
  }
  return flow;
}
