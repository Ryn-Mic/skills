function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/**
 * 联调状态只在接口契约上声明一次（x-integration-status），
 * 接口目录、接口弹窗和流程图节点共用同一份，避免图与契约不一致。
 */
export const STATUS_RULES = deepFreeze({
  extension: 'x-integration-status',
  exemptExtension: 'x-flow-exempt',
  order: ['reuse', 'new', 'changed', 'pending'],
  items: {
    reuse: { label: '复用', title: '复用已有接口', hint: '接口已存在，本次不改动，前端直接对接' },
    new: { label: '新增', title: '本次新增接口', hint: '本次需求新建的接口' },
    changed: { label: '改造', title: '本次改造接口', hint: '接口已存在，本次修改了请求或响应' },
    pending: { label: '待确认', title: '待确认', hint: '证据不足，需与后端确认后再对接' },
  },
});

/** 返回合法的状态键；缺失或取值无效时返回 undefined。 */
export function statusOf(api) {
  const key = api?.[STATUS_RULES.extension];
  return typeof key === 'string' && Object.hasOwn(STATUS_RULES.items, key) ? key : undefined;
}
