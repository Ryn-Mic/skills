const annotationManifest = docData.annotations;
const annotationRules = annotationManifest.rules;
const annotationTargets = new Map(annotationManifest.targets.map(target => [target.id, target]));
const annotationState = {
  notes: new Map(),
  settings: {template: annotationRules.defaultTemplate, includeSource: false},
  persistent: true,
  storageKey: annotationRules.storagePrefix + annotationManifest.document.identity,
};

function validateAnnotationTemplate(template) {
  if (typeof template !== 'string' || !template.trim()) throw new Error('提示词模板不能为空。');
  const found = [...template.matchAll(/\{\{([^{}]*)\}\}/g)].map(match => match[1]);
  const unknown = found.filter(key => !annotationRules.placeholders.includes(key));
  if (unknown.length) throw new Error(`不支持的占位符：${[...new Set(unknown)].join('、')}。`);
  const residue = template.replace(/\{\{([^{}]*)\}\}/g, '');
  if (residue.includes('{{') || residue.includes('}}')) throw new Error('占位符格式有误，请使用 {{source}}、{{locations}}、{{annotations}}。');
  const missing = annotationRules.placeholders.filter(key => !found.includes(key));
  if (missing.length) throw new Error(`缺少必需占位符：${missing.map(key => `{{${key}}}`).join('、')}。`);
  return template;
}
function annotationFence(text, language = 'markdown') {
  const longest = Math.max(0, ...[...String(text).matchAll(/`+/g)].map(match => match[0].length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${language}\n${text}\n${fence}`;
}
function annotationLocation(target) {
  return `L${target.line}${target.endLine > target.line ? `–L${target.endLine}` : ''}`;
}
function activeAnnotationEntries() {
  return annotationManifest.targets.filter(target => annotationState.notes.has(target.id)).map(target => ({target, text: annotationState.notes.get(target.id).text}));
}
function formatAnnotationExport(entries = activeAnnotationEntries(), settings = annotationState.settings) {
  validateAnnotationTemplate(settings.template);
  const info = annotationManifest.document;
  let source = `- 文件：${info.sourcePath ? JSON.stringify(info.sourcePath) : '源稿位置未记录'}\n- 文档：${info.title}\n- 版本：${info.version}\n- 内容指纹：sha256:${info.fingerprint}`;
  if (settings.includeSource) source += `\n\n### 完整原稿\n\n${annotationFence(docData.source)}`;
  const locations = entries.map(({target}, index) => {
    const id = `A${String(index + 1).padStart(3, '0')}`;
    const specific = target.kind === 'api'
      ? `- 接口：${target.method} ${target.path}\n- operationId：${target.operationId}\n- 契约位置：${target.pointer}`
      : `- 标题路径：${target.breadcrumb.join(' > ')}`;
    return `### ${id}\n- 类型：${target.kind === 'api' ? '接口' : '章节'}\n${specific}\n- 源稿位置：${annotationLocation(target)}\n- 锚点：#${target.anchor}\n\n原文片段：\n\n${annotationFence(target.excerpt)}`;
  }).join('\n\n') || '暂无标注位置。';
  const annotations = entries.map(({text}, index) => `### A${String(index + 1).padStart(3, '0')}\n\n${annotationFence(text)}`).join('\n\n') || '暂无标注。';
  const values = {source, locations, annotations};
  // One pass only: user text containing placeholder syntax is never expanded again.
  return settings.template.replace(/\{\{(source|locations|annotations)\}\}/g, (_, key) => values[key]);
}
function loadAnnotations() {
  try {
    const raw = globalThis.localStorage.getItem(annotationState.storageKey);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || saved.version !== annotationRules.version || typeof saved.notes !== 'object' || !saved.notes) throw new Error('Invalid annotation data');
    for (const [id, note] of Object.entries(saved.notes)) {
      if (annotationTargets.has(id) && typeof note?.text === 'string' && note.text.trim()) annotationState.notes.set(id, {text: note.text});
    }
    if (saved.settings) {
      validateAnnotationTemplate(saved.settings.template);
      annotationState.settings = {template: saved.settings.template, includeSource: saved.settings.includeSource === true};
    }
  } catch (_) { annotationState.persistent = false; }
}
function persistAnnotations() {
  if (!annotationState.persistent) return;
  try {
    globalThis.localStorage.setItem(annotationState.storageKey, JSON.stringify({version: annotationRules.version, notes: Object.fromEntries(annotationState.notes), settings: annotationState.settings}));
  } catch (_) { annotationState.persistent = false; }
}
function annotationStorageNotice() {
  return annotationState.persistent ? '标注保存在当前浏览器，不改写源稿，也不会随 HTML 自动传给他人。' : '本地存储不可用，标注仅保留在本次会话。关闭前请复制标注备份。';
}
function refreshAnnotationControls() {
  const count = annotationState.notes.size;
  $$('[data-annotation-count]').forEach(node => {node.textContent = String(count);});
  $$('[data-action="annotations-copy"]').forEach(button => {button.disabled = count === 0;});
  $$('[data-note-target]').forEach(button => {
    const target = annotationTargets.get(button.dataset.noteTarget);
    if (!target) return;
    const exists = annotationState.notes.has(target.id);
    button.classList.toggle('has-annotation', exists);
    button.title = exists ? '编辑标注' : '添加标注';
    button.setAttribute('aria-label', `${exists ? '编辑' : '添加'}标注：${target.title}`);
    const indicator = $('.annotation-indicator', button);
    if (indicator) {indicator.hidden = !exists; indicator.textContent = exists ? '1' : '';}
  });
  const warning = $('#annotation-storage-warning');
  if (warning) {warning.hidden = annotationState.persistent; warning.textContent = annotationState.persistent ? '' : '标注仅本次会话有效';}
  $$('.annotation-storage-notice').forEach(node => {node.textContent = annotationStorageNotice(); node.classList.toggle('is-warning', !annotationState.persistent);});
}
function annotationButton(label, action, targetId) {
  const button = element('button', '', label);button.type = 'button';button.dataset.action = action;
  if (targetId) button.dataset.annotationId = targetId;
  return button;
}
function annotationTargetCaption(target) {
  return target.kind === 'api' ? `${target.method} ${target.path} · ${target.operationId}` : target.breadcrumb.join(' > ');
}
function showAnnotationEditor(id) {
  const target = annotationTargets.get(id);if (!target) return;
  let input, initial = annotationState.notes.get(id)?.text || '';
  openDialog(`${initial ? '编辑' : '添加'}标注`, body => {
    body.append(element('p', 'annotation-caption', annotationTargetCaption(target)));
    body.append(element('p', 'annotation-location', `${annotationManifest.document.sourcePath || '源稿位置未记录'} · ${annotationLocation(target)}`));
    const quote = element('details', 'annotation-excerpt');quote.append(element('summary', '', '查看对应原文'));
    const pre = element('pre');pre.append(element('code', '', target.excerpt));quote.append(pre);body.append(quote);
    const label = element('label', 'annotation-input-label', '标注内容');label.htmlFor = 'annotation-input';
    input = element('textarea', 'annotation-input');input.id = 'annotation-input';input.value = initial;input.placeholder = '描述这里需要调整的内容、原因或预期效果，可分行填写。';
    const error = element('p', 'annotation-error');error.setAttribute('role', 'alert');error.hidden = true;
    const save = annotationButton('保存标注', '');save.className = 'primary-button';delete save.dataset.action;
    save.addEventListener('click', () => {
      if (!input.value.trim()) {error.textContent = '请输入标注内容；如需移除，请使用删除标注。';error.hidden = false;input.focus();return;}
      annotationState.notes.set(id, {text: input.value});initial = input.value;
      persistAnnotations();refreshAnnotationControls();closeDialog();toast(annotationState.persistent ? '标注已保存' : '标注已保留在本次会话，请及时复制');
    });
    const cancel = annotationButton('取消', 'dialog-close');
    const actions = element('div', 'annotation-actions');actions.append(save, cancel);
    if (annotationState.notes.has(id)) {
      const remove = annotationButton('删除标注', '');delete remove.dataset.action;remove.className = 'danger-button';
      remove.addEventListener('click', () => {annotationState.notes.delete(id);initial = input.value;persistAnnotations();refreshAnnotationControls();closeDialog();toast('标注已删除');});
      actions.append(remove);
    }
    const notice = element('p', 'annotation-storage-notice', annotationStorageNotice());
    body.append(label, input, error, actions, notice);
  }, {kind: 'annotation', canClose: () => !input || input.value === initial || globalThis.confirm('当前标注尚未保存，确定放弃修改吗？'), hasUnsavedChanges: () => Boolean(input && input.value !== initial)});
}
function renderAnnotationList(host) {
  host.replaceChildren();
  const entries = activeAnnotationEntries();
  if (!entries.length) {host.append(element('p', 'empty-state', '还没有标注。使用标题旁或接口上的标注按钮添加。'));return;}
  for (const {target, text} of entries) {
    const item = element('article', 'annotation-list-item');item.append(element('strong', '', target.title));
    item.append(element('p', 'annotation-caption', annotationTargetCaption(target)));
    item.append(element('p', 'annotation-location', annotationLocation(target)));
    item.append(element('p', 'annotation-text', text));
    const actions = element('div', 'annotation-actions');
    actions.append(annotationButton('定位', 'annotation-locate', target.id), annotationButton('编辑', 'annotation-edit', target.id), annotationButton('删除', 'annotation-delete', target.id));
    item.append(actions);host.append(item);
  }
}
function showAnnotations() {
  let host;
  openDialog('页面标注', body => {
    const toolbar = element('div', 'annotation-actions');toolbar.append(annotationButton('复制标注', 'annotations-copy'), annotationButton('复制设置', 'annotation-settings'));
    const notice = element('p', 'annotation-storage-notice', annotationStorageNotice());
    host = element('div', 'annotation-list');renderAnnotationList(host);body.append(toolbar, notice, host);refreshAnnotationControls();
  }, {kind: 'annotations', onResume: () => {renderAnnotationList(host);refreshAnnotationControls();}});
}
function deleteAnnotation(id) {
  if (!annotationState.notes.has(id)) return;
  annotationState.notes.delete(id);persistAnnotations();
  $$('.annotation-list').forEach(renderAnnotationList);refreshAnnotationControls();toast('标注已删除');
}
function locateAnnotation(id) {
  const target = annotationTargets.get(id);if (!target) return;
  while ($('#viewer-dialog').open) {
    const count = state.dialogStack.length;closeDialog();
    if (state.dialogStack.length === count) return;
  }
  const node = document.getElementById(target.anchor);if (!node) return;
  if (target.kind === 'api') node.open = true;
  node.scrollIntoView({block: 'start', behavior: 'instant'});
  node.classList.add('annotation-highlight');setTimeout(() => node.classList.remove('annotation-highlight'), 1800);
}
async function copyAnnotations() {
  if (!annotationState.notes.size) {toast('还没有标注可复制');return;}
  await copyText(formatAnnotationExport());
}
function showAnnotationSettings() {
  let template, include, initial;
  const current = () => JSON.stringify([template.value, include.checked]);
  openDialog('复制标注设置', body => {
    body.append(element('p', 'muted', '固定提示词可以编辑。三个占位符由脚本注入，不执行任何模板代码。'));
    const help = element('div', 'annotation-placeholder-help');
    for (const [key, text] of [['source', '源稿位置、版本、指纹及可选的完整原稿'], ['locations', '标注位置与对应原文片段'], ['annotations', '按编号对应的用户标注']]) {
      const line = element('p');line.append(element('code', '', `{{${key}}}`), document.createTextNode(` ${text}`));help.append(line);
    }
    const label = element('label', 'annotation-input-label', '提示词模板');label.htmlFor = 'annotation-template';
    template = element('textarea', 'annotation-input annotation-template');template.id = 'annotation-template';template.value = annotationState.settings.template;template.spellcheck = false;
    const includeLabel = element('label', 'annotation-include-source');include = element('input');include.type = 'checkbox';include.checked = annotationState.settings.includeSource;
    includeLabel.append(include, document.createTextNode('同时附带完整 Markdown 原稿（内容可能较长）'));
    const error = element('p', 'annotation-error');error.setAttribute('role', 'alert');error.hidden = true;
    const previewLabel = element('label', 'annotation-input-label', '最终复制内容预览');previewLabel.htmlFor = 'annotation-preview';
    const preview = element('textarea', 'annotation-input annotation-preview');preview.id = 'annotation-preview';preview.readOnly = true;
    const updatePreview = () => {
      try {preview.value = formatAnnotationExport(activeAnnotationEntries(), {template: template.value, includeSource: include.checked});error.hidden = true;}
      catch (problem) {error.textContent = problem.message;error.hidden = false;preview.value = '';}
    };
    const save = annotationButton('保存设置', '');delete save.dataset.action;save.className = 'primary-button';
    save.addEventListener('click', () => {
      try {validateAnnotationTemplate(template.value);} catch (problem) {error.textContent = problem.message;error.hidden = false;template.focus();return;}
      annotationState.settings = {template: template.value, includeSource: include.checked};initial = current();persistAnnotations();refreshAnnotationControls();closeDialog();toast('复制设置已保存');
    });
    const reset = annotationButton('恢复默认', '');delete reset.dataset.action;
    reset.addEventListener('click', () => {template.value = annotationRules.defaultTemplate;include.checked = false;updatePreview();});
    const actions = element('div', 'annotation-actions');actions.append(save, reset, annotationButton('取消', 'dialog-close'));
    body.append(help, label, template, includeLabel, error, previewLabel, preview, actions, element('p', 'annotation-storage-notice', annotationStorageNotice()));
    initial = current();template.addEventListener('input', updatePreview);include.addEventListener('change', updatePreview);updatePreview();
  }, {kind: 'annotation-settings', canClose: () => !template || current() === initial || globalThis.confirm('复制设置尚未保存，确定放弃修改吗？'), hasUnsavedChanges: () => Boolean(template && current() !== initial)});
}
function initializeAnnotations() {
  loadAnnotations();refreshAnnotationControls();
  const header = $('.site-header');
  const sizeHeader = () => {
    if (header) document.documentElement.style.setProperty('--header-height', `${Math.ceil(header.getBoundingClientRect().height)}px`);
  };
  sizeHeader();
  if ('ResizeObserver' in globalThis && header) new ResizeObserver(sizeHeader).observe(header);
  else globalThis.addEventListener('resize', sizeHeader);
  if (!globalThis.CSS?.supports('(anchor-scope:--api-summary) and (top:anchor(center))')) {
    const centerButton = summary => {
      const entry = summary.closest('.api-entry');
      const rect = summary.getBoundingClientRect();
      const center = rect.top - entry.getBoundingClientRect().top + rect.height / 2;
      entry.style.setProperty('--summary-center', `${center}px`);
    };
    const summaries = $$('.api-entry .api-summary');
    if ('ResizeObserver' in globalThis) {
      const observer = new ResizeObserver(entries => entries.forEach(({target}) => centerButton(target)));
      summaries.forEach(summary => observer.observe(summary));
    } else {
      summaries.forEach(centerButton);
      globalThis.addEventListener('resize', () => summaries.forEach(centerButton));
    }
  }
  globalThis.addEventListener('beforeunload', event => {
    if (state.dialogStack.some(frame => frame.hasUnsavedChanges?.())) {event.preventDefault();event.returnValue = '';}
  });
}
