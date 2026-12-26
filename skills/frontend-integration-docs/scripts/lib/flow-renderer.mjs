import dagre from '@dagrejs/dagre';
import { FLOW_RULES } from './flow-rules.mjs';
import { STATUS_RULES, statusOf } from './status-rules.mjs';

const R = FLOW_RULES;
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attr = escape;
const isNonAscii = char => /[^\x00-\x7f]/u.test(char);

function wrap(value, max) {
  const result = [];
  for (const paragraph of String(value ?? '').split('\n')) {
    let line = '', units = 0;
    for (const char of paragraph) {
      const width = isNonAscii(char) ? R.text.glyphWrapUnits.nonAscii : R.text.glyphWrapUnits.ascii;
      if (units + width > max && line) { result.push(line); line = ''; units = 0; }
      line += char; units += width;
    }
    result.push(line);
  }
  return result;
}

function nodeSize(node, apis) {
  const api = node.type === 'api' ? apis.get(node.operationId) : null;
  const label = api?.summary || node.label || node.id;
  const lines = wrap(label, R.text.wrapUnits[node.type] || R.text.wrapUnits.fallback);
  const textWidth = Math.max(0, ...lines.map(line => [...line].reduce((sum, char) => sum + (isNonAscii(char) ? R.text.glyphWidth.nonAscii : R.text.glyphWidth.ascii), 0)));
  const textHeight = lines.length * R.text.lineHeight;
  if (node.type === 'terminal') {
    const policy = R.nodes.terminal;
    const diameter = Math.max(policy.minimumDiameter, Math.ceil(Math.hypot(textWidth, textHeight) + policy.diagonalPadding));
    return {width: diameter, height: diameter, lines};
  }
  if (node.type === 'decision') {
    const policy = R.nodes.decision;
    return {width: Math.max(policy.minimumWidth, textWidth * policy.textDimensionMultiplier + policy.padding), height: Math.max(policy.minimumHeight, textHeight * policy.textDimensionMultiplier + policy.padding), lines};
  }
  if (node.type === 'api') {
    const pathLines = wrap(api?.path || node.operationId || '', R.text.wrapUnits.path);
    return {width: R.nodes.api.width, height: R.nodes.api.heightBase + (lines.length + pathLines.length) * R.text.lineHeight + (node.repeatable ? R.nodes.repeatable.extraHeight : 0), lines, pathLines, api};
  }
  const policy = R.nodes[node.type] || R.nodes.business;
  return {width: policy.width, height: Math.max(policy.minimumHeight, lines.length * policy.lineBoxHeight + policy.verticalPadding), lines};
}

function textLines(lines, x, firstY, className = '', font = 'label') {
  return `<text class="${className}" text-anchor="middle" style="font-size:${R.text.fontSize[font]}px">${lines.map((line, i) => `<tspan x="${x}" y="${firstY + i * R.text.lineHeight}">${escape(line)}</tspan>`).join('')}</text>`;
}

function shape(node, layout, apiMap) {
  const size = nodeSize(node, apiMap);
  const {width: w, height: h} = size;
  const x = layout.x - w / 2, y = layout.y - h / 2;
  const status = size.api ? statusOf(size.api) : undefined;
  const cls = `flow-node flow-${node.type}${size.api ? ` method-${size.api.method}` : ''}${status ? ` status-${status}` : ''}${node.repeatable ? ' flow-repeatable' : ''}`;
  let form;
  if (node.type === 'terminal') form = `<circle cx="${layout.x}" cy="${layout.y}" r="${w / 2}"/>`;
  else if (node.type === 'decision') form = `<polygon points="${layout.x},${y} ${x + w},${layout.y} ${layout.x},${y + h} ${x},${layout.y}"/>`;
  else if (node.type === 'parallel') {
    const inset = R.nodes.parallel.sideInset;
    form = `<polygon points="${x + inset},${y} ${x + w - inset},${y} ${x + w},${layout.y} ${x + w - inset},${y + h} ${x + inset},${y + h} ${x},${layout.y}"/>`;
  } else form = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${R.nodes.cornerRadius}"/>`;
  let content = '';
  if (size.api) {
    const badge = R.nodes.api.badge;
    content += `<rect class="method-badge-bg" x="${x + badge.x}" y="${y + badge.y}" width="${badge.width}" height="${badge.height}" rx="${badge.cornerRadius}"/><text class="method-badge-label" x="${x + badge.x + badge.width / 2}" y="${y + badge.y + badge.baseline}" text-anchor="middle" style="font-size:${R.text.fontSize.badge}px">${escape(size.api.method.toUpperCase())}</text>`;
    if (status) {
      const sb = R.nodes.api.statusBadge, bx = x + w - sb.inset - sb.width;
      content += `<rect class="status-badge-bg" x="${bx}" y="${y + badge.y}" width="${sb.width}" height="${badge.height}" rx="${badge.cornerRadius}"/><text class="status-badge-label" x="${bx + sb.width / 2}" y="${y + badge.y + badge.baseline}" text-anchor="middle" style="font-size:${R.text.fontSize.badge}px">${escape(STATUS_RULES.items[status].label)}</text>`;
    }
    content += textLines(size.lines, layout.x, y + R.nodes.api.labelBaseline, 'flow-label');
    content += textLines(size.pathLines, layout.x, y + R.nodes.api.labelBaseline + size.lines.length * R.text.lineHeight, 'flow-path', 'path');
  } else content = textLines(size.lines, layout.x, layout.y - (size.lines.length - 1) * R.text.lineHeight / 2 + R.text.centeredBaselineOffset - (node.repeatable ? 10 : 0), 'flow-label');
  if (node.repeatable) content += `<text class="flow-repeat-label" x="${layout.x}" y="${y + h - R.nodes.repeatable.baselineInset}" text-anchor="middle">↻ ${size.api ? '循环调用' : '循环执行'}</text>`;
  const apiAttributes = node.type === 'api' ? ` tabindex="0" role="button" data-action="${R.nodes.api.action}" data-operation-id="${attr(node.operationId)}" aria-label="查看接口 ${attr(size.api?.summary || node.label)}"` : '';
  return `<g class="${cls}" data-node-id="${attr(node.id)}" data-node-type="${attr(node.type)}" data-x="${x}" data-y="${y}" data-width="${w}" data-height="${h}"${node.repeatable ? ' data-repeatable="true"' : ''}${apiAttributes}>${form}${content}</g>`;
}

/** The forward layout stays acyclic; return paths keep their direction in reserved outer lanes. */
export function renderFlow(flow, apis, index = 0) {
  const apiMap = new Map(apis.map(api => [api.operationId, api]));
  const graph = new dagre.graphlib.Graph({multigraph: R.layout.multigraph});
  graph.setGraph({rankdir: R.direction, ranker: R.layout.ranker, acyclicer: R.layout.acyclicer, nodesep: R.layout.nodesep, ranksep: R.layout.ranksep, marginx: R.layout.marginx, marginy: R.layout.marginy});
  graph.setDefaultEdgeLabel(() => ({}));
  const members = new Map(), groupSizes = new Map(), groupPolicy = R.groups;
  for (const group of flow.groups || []) {
    const nodes = flow.nodes.filter(n => group.nodeIds.includes(n.id));
    const columns = Math.min(groupPolicy.maximumColumns, Math.max(nodes.length, groupPolicy.minimumColumns));
    const rows = Math.ceil(nodes.length / columns);
    const cellHeight = Math.max(groupPolicy.minimumCellHeight, ...nodes.map(node => nodeSize(node, apiMap).height));
    const width = columns * groupPolicy.columnWidth + groupPolicy.horizontalPadding * 2;
    const height = groupPolicy.headerHeight + rows * cellHeight + Math.max(0, rows - 1) * groupPolicy.rowGap + groupPolicy.bottomPadding;
    groupSizes.set(group.id, {width, height, cellHeight, columns, nodes});
    graph.setNode(group.id, {width, height});
    nodes.forEach(n => members.set(n.id, group.id));
  }
  for (const node of flow.nodes) if (!members.has(node.id)) graph.setNode(node.id, nodeSize(node, apiMap));
  const directed = flow.edges.map((edge, index) => ({...edge, index, from: members.get(edge.from) || edge.from, to: members.get(edge.to) || edge.to}))
    .filter(edge => graph.hasNode(edge.from) && graph.hasNode(edge.to) && !(edge.from === edge.to && members.has(flow.edges[edge.index].from)));
  const outgoing = new Map(graph.nodes().map(id => [id, []]));
  const incoming = new Map(graph.nodes().map(id => [id, 0]));
  for (const edge of directed) {outgoing.get(edge.from).push(edge);incoming.set(edge.to, incoming.get(edge.to) + 1);}
  const visited = new Map(), feedback = new Set();
  const visit = id => {
    visited.set(id, 1);
    for (const edge of outgoing.get(id)) {
      if (visited.get(edge.to) === 1) feedback.add(edge.index);
      else if (!visited.has(edge.to)) visit(edge.to);
    }
    visited.set(id, 2);
  };
  // Follow source flow relationships, not final coordinates: layout must not change loop semantics.
  for (const id of [...graph.nodes().filter(id => !incoming.get(id)), ...graph.nodes()]) if (!visited.has(id)) visit(id);
  const loopEdges = directed.filter(edge => feedback.has(edge.index));
  for (const edge of directed.filter(edge => !feedback.has(edge.index))) {
    const label = R.edges.label;
    graph.setEdge(edge.from, edge.to, {label: edge.label || '', width: (edge.label || '').length * label.widthPerCharacter + label.widthPadding, height: edge.label ? label.height : 0, minlen: R.edges.minimumRankLength, weight: R.edges.weight}, String(edge.index));
  }
  // Keep layout acyclic. Return paths have their own lanes instead of being reversed by the ranker.
  dagre.layout(graph);
  const headroom = loopEdges.length ? R.edges.loop.topPadding + loopEdges.length * R.edges.loop.laneGap : 0;
  graph.nodes().forEach(id => {graph.node(id).y += headroom;});
  const routed = graph.edges().map(key => {
    const edge = graph.edge(key);
    return {...edge, from: key.v, to: key.w, loop: false, points: edge.points.map(point => ({x: point.x, y: point.y + headroom})), y: edge.y + headroom};
  });
  const rankBoundary = (node, side) => Math[side === 'left' ? 'min' : 'max'](...graph.nodes().map(id => graph.node(id)).filter(peer => Math.abs(peer.x - node.x) < 1).map(peer => peer.x + (side === 'left' ? -peer.width : peer.width) / 2));
  loopEdges.forEach((edge, index) => {
    const from = graph.node(edge.from), to = graph.node(edge.to);
    const right = rankBoundary(from, 'right') + R.edges.loop.sideGap;
    const left = rankBoundary(to, 'left') - R.edges.loop.sideGap;
    const lane = R.layout.marginy + index * R.edges.loop.laneGap;
    const width = (edge.label || '').length * R.edges.label.widthPerCharacter + R.edges.label.widthPadding;
    routed.push({...edge, loop: true, x: (right + left) / 2, y: lane, width, points: [
      {x: from.x + from.width / 2, y: from.y}, {x: right, y: from.y}, {x: right, y: lane},
      {x: left, y: lane}, {x: left, y: to.y}, {x: to.x - to.width / 2, y: to.y},
    ]});
  });
  const minX = Math.min(0, ...routed.map(edge => edge.label ? edge.x - edge.width / 2 - R.layout.marginx : 0));
  const maxX = Math.max(graph.graph().width, ...routed.map(edge => edge.label ? edge.x + edge.width / 2 + R.layout.marginx : 0));
  const shiftX = -minX;
  if (shiftX) graph.nodes().forEach(id => {graph.node(id).x += shiftX;});
  const width = Math.ceil(maxX + shiftX), height = Math.ceil(graph.graph().height + headroom);
  const marker = `${R.edges.arrow.idPrefix}-${index}`;
  const edges = routed.map(edge => {
    const label = R.edges.label, loop = edge.loop;
    const points = edge.points.map(p => `${p.x + shiftX},${p.y}`).join(' ');
    return `<g class="flow-edge${loop ? ' flow-edge-loop' : ''}" data-from="${attr(edge.from)}" data-to="${attr(edge.to)}"><polyline points="${points}" fill="none" marker-end="url(#${marker}${loop ? '-loop' : ''})"/>${edge.label ? `<rect x="${edge.x + shiftX - edge.width / 2}" y="${edge.y - label.height / 2}" width="${edge.width}" height="${label.height}" rx="${label.cornerRadius}"/><text x="${edge.x + shiftX}" y="${edge.y + label.baseline}" text-anchor="middle" style="font-size:${R.text.fontSize.edge}px">${escape(edge.label)}</text>` : ''}</g>`;
  }).join('');
  const groups = (flow.groups || []).map(group => {
    const layout = graph.node(group.id), size = groupSizes.get(group.id);
    const x = layout.x - size.width / 2, y = layout.y - size.height / 2;
    return `<g class="flow-group" data-group-id="${attr(group.id)}"><rect x="${x}" y="${y}" width="${size.width}" height="${size.height}" rx="${groupPolicy.cornerRadius}"/><text x="${layout.x}" y="${y + groupPolicy.titleBaseline}" text-anchor="middle" style="font-size:${R.text.fontSize.group}px">${escape(groupPolicy.title)}</text>${size.nodes.map((node, i) => shape(node, {x: x + groupPolicy.horizontalPadding + groupPolicy.columnWidth / 2 + (i % size.columns) * groupPolicy.columnWidth, y: y + groupPolicy.headerHeight + size.cellHeight / 2 + Math.floor(i / size.columns) * (size.cellHeight + groupPolicy.rowGap)}, apiMap)).join('')}</g>`;
  }).join('');
  const nodes = flow.nodes.filter(node => !members.has(node.id)).map(node => shape(node, graph.node(node.id), apiMap)).join('');
  const arrowSize = R.edges.arrow.size;
  const arrow = id => `<marker id="${id}" markerWidth="${arrowSize}" markerHeight="${arrowSize}" refX="${arrowSize - R.edges.arrow.tipInset}" refY="${arrowSize / 2}" orient="auto"><path d="M0,0 L${arrowSize},${arrowSize / 2} L0,${arrowSize} Z"/></marker>`;
  const presentTypes = new Set(flow.nodes.map(n => n.type));
  const hasLoop = loopEdges.length > 0 || flow.nodes.some(n => n.repeatable);
  const hasGroup = (flow.groups || []).length > 0;
  const presentStatuses = STATUS_RULES.order.filter(key => flow.nodes.some(n => n.type === 'api' && statusOf(apiMap.get(n.operationId)) === key));
  const typeLegendItems = [
    presentTypes.has('terminal') && '<span class="legend-terminal">开始 / 结束</span>',
    presentTypes.has('api') && '<span class="legend-api">API 接口 · 颜色表示请求方法</span>',
    presentTypes.has('decision') && '<span class="legend-decision">条件判断</span>',
    (presentTypes.has('parallel') || hasGroup) && '<span class="legend-parallel">并行业务 · 无顺序</span>',
    hasLoop && '<span class="legend-loop">↻ 循环 / 可重复调用</span>',
    presentTypes.has('error') && '<span class="legend-error">异常</span>',
  ].filter(Boolean).join('');
  const statusLegendItems = (presentStatuses.length ? presentStatuses : STATUS_RULES.order)
    .map(key => `<span class="legend-status status-${key}" title="${escape(STATUS_RULES.items[key].hint)}">${escape(STATUS_RULES.items[key].title)}</span>`).join('');
  const toolbarHint = width > 960 ? '点击接口节点打开详情 · 可横向滚动或拖拽画布' : '点击接口节点打开详情弹窗';
  return `<section class="flow-panel" data-flow="${index}" data-direction="${R.direction}" data-overflow="${R.viewport.overflow}" aria-label="业务流程图"><div class="flow-toolbar"><span class="flow-hint">${toolbarHint}</span><div class="button-group"><button type="button" data-action="zoom-out" aria-label="缩小流程图">−</button><output class="flow-scale" aria-live="polite">${Math.round(R.viewport.naturalScale * 100)}%</output><button type="button" data-action="zoom-in" aria-label="放大流程图">＋</button><button type="button" data-action="flow-reset">100%</button><button type="button" data-action="flow-fit">适应宽度</button><button type="button" data-action="flow-fullscreen">全屏</button></div></div><div class="flow-viewport-wrap"><div class="flow-viewport" tabindex="0" aria-label="可滚动横向流程图"><svg class="flow-svg" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="横向业务流程图" data-direction="${R.direction}" data-natural-width="${width}" data-natural-height="${height}"><defs>${arrow(marker)}${arrow(marker + '-loop')}</defs>${edges}${groups}${nodes}</svg></div></div><div class="flow-legend">${typeLegendItems}</div><div class="flow-legend flow-status-legend"><span class="legend-title">接口状态</span>${statusLegendItems}</div></section>`;
}
