/**
 * The renderer owns flow presentation. Authors and agents supply business nodes
 * and edges; direction, shape geometry, wrapping and overflow are script rules.
 * Values are CSS/SVG pixels unless the name explicitly says units or scale.
 */
function deepFreeze(value) {
  if(value&&typeof value==='object'&&!Object.isFrozen(value)) {
    for(const child of Object.values(value))deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const FLOW_RULES = deepFreeze({
  direction: 'LR',
  layout: {
    ranker: 'network-simplex',
    acyclicer: 'greedy',
    nodesep: 32,
    ranksep: 56,
    marginx: 24,
    marginy: 24,
    multigraph: true,
  },
  text: {
    fontSize: {label: 12, path: 10, badge: 11, edge: 11, group: 12},
    lineHeight: 20,
    centeredBaselineOffset: 5,
    glyphWrapUnits: {ascii: 1.5, nonAscii: 2.4},
    // Conservative bounds for installed system fonts, not a font download.
    glyphWidth: {ascii: 12, nonAscii: 14},
    wrapUnits: {terminal: 14, decision: 18, parallel: 19, business: 22, loop: 22, error: 22, api: 27, path: 31, fallback: 22},
    preserveExplicitLineBreaks: true,
    shrinkTextToFit: false,
  },
  nodes: {
    cornerRadius: 7,
    terminal: {minimumDiameter: 76, diagonalPadding: 32, sizing: 'text-diagonal'},
    decision: {minimumWidth: 144, minimumHeight: 96, textDimensionMultiplier: 2, padding: 20, sizing: 'padded-text-diamond'},
    api: {
      width: 228,
      heightBase: 54,
      labelBaseline: 52,
      badge: {x: 12, y: 10, width: 64, height: 22, cornerRadius: 4, baseline: 16},
      statusBadge: {width: 48, inset: 12},
      action: 'api-open',
    },
    business: {width: 192, minimumHeight: 70, lineBoxHeight: 21, verticalPadding: 30},
    loop: {width: 192, minimumHeight: 94, lineBoxHeight: 21, verticalPadding: 54},
    repeatable: {extraHeight: 24, baselineInset: 12},
    error: {width: 192, minimumHeight: 70, lineBoxHeight: 21, verticalPadding: 30},
    parallel: {width: 184, minimumHeight: 70, lineBoxHeight: 21, verticalPadding: 30, sideInset: 20},
  },
  groups: {
    title: '并行业务处理 · 无先后顺序',
    layout: 'atomic-unordered-set',
    memberOrder: 'source-order-for-display-only',
    internalArrows: false,
    maximumColumns: 2,
    minimumColumns: 1,
    minimumCellHeight: 78,
    columnWidth: 202,
    rowGap: 20,
    horizontalPadding: 14,
    headerHeight: 52,
    bottomPadding: 20,
    titleBaseline: 26,
    cornerRadius: 10,
  },
  edges: {
    loop: {topPadding: 16, laneGap: 40, sideGap: 24},
    weight: 1,
    minimumRankLength: 1,
    label: {widthPerCharacter: 13, widthPadding: 12, height: 24, baseline: 5, cornerRadius: 4},
    arrow: {size: 8, tipInset: 1, idPrefix: 'arrow'},
  },
  viewport: {
    naturalScale: 1,
    automaticFit: false,
    overflow: 'local-scroll',
    maximumNaturalWidth: null,
    naturalWidthPolicy: 'preserve-complete-layout',
    zoom: {minimum: 0.15, maximum: 3, step: 1.2, fitMaximum: 1, fitPadding: 24},
  },
});
