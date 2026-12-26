'use strict';
const docData = JSON.parse(document.getElementById('document-data').textContent);
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const state = {lastFocus: null, dialogStack: [], activeSchema: null, schemaExpanded: false, toastTimer: null, pageScroll: null};
function lockPageScroll() {
  if (state.pageScroll) return;
  state.pageScroll = {left: window.scrollX, top: window.scrollY};
  document.documentElement.classList.add('dialog-open');
}
function unlockPageScroll() {
  if (!state.pageScroll) return;
  const position = state.pageScroll;
  state.pageScroll = null;
  document.documentElement.classList.remove('dialog-open');
  window.scrollTo({...position, behavior: 'instant'});
}
const element = (name, className, text) => { const node = document.createElement(name); if(className) node.className = className; if(text !== undefined) node.textContent = String(text); return node; };
function toast(message) {
  const node = $('#feedback');
  const dialog=$('#viewer-dialog');
  (dialog.open ? dialog : document.body).append(node);
  node.textContent = message; node.hidden = false;
  clearTimeout(state.toastTimer); state.toastTimer = setTimeout(() => {node.hidden = true;}, 2600);
}
function refreshDialogHeader() {
  const dialog=$('#viewer-dialog'),frame=state.dialogStack.at(-1),back=$('#dialog-back');
  if(!frame)return;
  $('#dialog-title').textContent=frame.title;
  dialog.dataset.view=frame.kind;
  if(frame.operationId)dialog.dataset.operationId=frame.operationId;else delete dialog.dataset.operationId;
  const annotation = $('#dialog-annotation');
  if (annotation) {
    annotation.hidden = frame.kind !== 'api';
    if (frame.kind === 'api') annotation.dataset.noteTarget = `api:${frame.operationId}`;
    else delete annotation.dataset.noteTarget;
    if (typeof refreshAnnotationControls === 'function') refreshAnnotationControls();
  }
  back.hidden=state.dialogStack.length<2;
  const previous=state.dialogStack.at(-2);
  back.textContent=previous?.kind==='api'?'返回接口':previous?.kind==='schema'?'返回 Schema':'返回上层';
}
function closeDialog() {
  const dialog=$('#viewer-dialog');if(!dialog.open)return;
  const frame=state.dialogStack.at(-1);
  if(frame?.canClose&&!frame.canClose())return;
  state.dialogStack.pop();
  frame?.onClose?.();
  const body=$('#dialog-body');body.replaceChildren();
  const previous=state.dialogStack.at(-1);
  if(previous) {
    body.append(previous.fragment);previous.fragment=null;
    previous.onResume?.();
    refreshDialogHeader();body.scrollTop=previous.scrollTop||0;
    if(previous.kind==='api')revealResponseCode(body);
    if(previous.focus?.isConnected)previous.focus.focus({preventScroll:true});else $('#dialog-close').focus({preventScroll:true});
    return;
  }
  dialog.close();delete dialog.dataset.view;delete dialog.dataset.operationId;
  unlockPageScroll();
  if(state.lastFocus?.isConnected)state.lastFocus.focus({preventScroll:true});state.lastFocus=null;
}
function openDialog(title, build, {kind='content',onClose=null,trigger=null,operationId=null,canClose=null,onResume=null,hasUnsavedChanges=null}={}) {
  const dialog=$('#viewer-dialog'),body=$('#dialog-body'),alreadyOpen=dialog.open;
  const current=state.dialogStack.at(-1);
  if(alreadyOpen&&current) {
    current.focus=document.activeElement;current.scrollTop=body.scrollTop;
    current.fragment=document.createDocumentFragment();
    while(body.firstChild)current.fragment.append(body.firstChild);
  } else state.lastFocus=trigger||document.activeElement;
  const frame={title,kind,onClose,operationId,canClose,onResume,hasUnsavedChanges,fragment:null,scrollTop:0,focus:null};
  state.dialogStack.push(frame);body.replaceChildren();build(body);refreshDialogHeader();body.scrollTop=0;
  if(!alreadyOpen) {
    lockPageScroll();
    try { dialog.showModal(); } catch (error) { unlockPageScroll(); throw error; }
  }
  if(kind==='api')revealResponseCode(body);
  $('#dialog-close').focus({preventScroll:true});
  return dialog;
}
function cleanupClosedDialog() {
  if($('#viewer-dialog').open)return;
  while(state.dialogStack.length)state.dialogStack.pop().onClose?.();
  $('#dialog-body').replaceChildren();
  unlockPageScroll();
  if(state.lastFocus?.isConnected)state.lastFocus.focus({preventScroll:true});state.lastFocus=null;
}
async function copyText(text, {manual = true} = {}) {
  try {
    if(navigator.clipboard?.writeText) {await navigator.clipboard.writeText(text);toast('已复制');return true;}
  } catch (_) { /* file:// clipboard permission varies by browser. */ }
  const active = document.activeElement;
  const area = element('textarea'); area.value = text;
  area.setAttribute('aria-label', '复制内容');
  Object.assign(area.style,{position:'fixed',left:'0',top:'0',width:'1px',height:'1px',opacity:'0'});
  const host = $('#viewer-dialog').open ? $('#dialog-body') : document.body;
  host.append(area);area.focus();area.select();area.setSelectionRange(0, text.length);
  let copied = false;
  try {copied = document.execCommand('copy');} catch (_) {copied = false;}
  area.remove();active?.focus();
  if(copied) {toast('已复制');return true;}
  if(manual) {
    openDialog('手动复制', body => {
      body.append(element('p','muted','浏览器未允许自动复制。内容已全选，请按 Ctrl+C 或 ⌘C。'));
      const input = element('textarea','source-input');input.value = text;input.setAttribute('aria-label','手动复制内容');body.append(input);
      setTimeout(() => {input.focus();input.select();},0);
    },{kind:'manual-copy'});
  }
  return false;
}
function showSource() {
  openDialog('Markdown 原稿', body => {
    const toolbar = element('div','source-toolbar');
    const search = element('input','source-search');search.type='search';search.placeholder='搜索原稿';search.setAttribute('aria-label','搜索 Markdown 原稿');
    const status = element('span','source-search-result');status.setAttribute('aria-live','polite');
    const copy = element('button','','复制');copy.type='button';copy.dataset.action='source-copy';
    const select = element('button','','全选');select.type='button';select.dataset.action='source-select-all';
    const next = element('button','','下一个');next.type='button';
    toolbar.append(search,next,copy,select,status);
    const source = element('textarea','source-input');source.id='markdown-source';source.readOnly=true;source.value=docData.source;source.spellcheck=false;source.setAttribute('aria-label','完整 Markdown 原稿');
    body.append(toolbar,source);
    let position=0,last='';
    function find() {
      const query = search.value;
      if(!query){status.textContent='';return;}
      if(query!==last){position=0;last=query;}
      const at = docData.source.toLowerCase().indexOf(query.toLowerCase(),position);
      const index = at<0 && position>0 ? docData.source.toLowerCase().indexOf(query.toLowerCase()) : at;
      if(index<0){status.textContent='没有匹配项';return;}
      position=index+query.length;
      source.setSelectionRange(index,position);
      const lines=docData.source.slice(0,index).split('\n').length;
      source.scrollTop=Math.max(0,(lines-4)*21);status.textContent=`已定位，第 ${lines} 行`;
    }
    search.addEventListener('input',find);search.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();find();}});next.addEventListener('click',find);
  },{kind:'source'});
}
function showContent(index) {
  const item=docData.contents[index];if(!item)return;
  openDialog(item.title || '完整内容',body=>{
    const toolbar=element('div','source-toolbar');const copy=element('button','','复制完整内容');copy.type='button';copy.addEventListener('click',()=>copyText(item.content));toolbar.append(copy);body.append(toolbar);
    const template=item.templateId?document.getElementById(item.templateId):null;
    if(template)body.append(template.content.cloneNode(true));
    else {const pre=element('pre','raw-json');pre.append(element('code','',item.content));body.append(pre);}
  },{kind:'content'});
}
async function openApi(operationId, trigger) {
  if(document.fullscreenElement){try{await document.exitFullscreen();}catch(_){}}
  $$('.flow-panel.is-fullscreen').forEach(panel=>{panel.classList.remove('is-fullscreen');$('[data-action="flow-fullscreen"]',panel).textContent='全屏';});
  const card=$$('.api-card').find(node=>node.dataset.operationId===operationId);
  const apiBody=card&&$(':scope > .api-body',card);
  if(!card||!apiBody){toast('接口不存在');return;}
  const placeholder=document.createComment(`API ${operationId} content`);apiBody.before(placeholder);
  const summary=$('.api-summary strong',card)?.textContent||operationId;
  openDialog(summary,body=>{
    const intro=element('div','api-modal-meta');
    const method=$('.method-badge',card)?.textContent||'';
    intro.classList.add(`method-${method.toLowerCase()}`);
    const path=$('.api-path',card)?.textContent||'';
    const copy=pathButton(path);
    copy.title='复制接口路径';
    copy.setAttribute('aria-label',copy.title);
    intro.append(element('span','method-badge',method),element('code','api-path',path),copy);
    const statusChip=$('.api-summary .status-chip',card);if(statusChip)intro.append(statusChip.cloneNode(true));
    const authChip=$('.api-summary .auth-chip',card);if(authChip)intro.append(authChip.cloneNode(true));
    $('.api-meta',apiBody).prepend(intro);
    body.append(apiBody);
    refreshPayloads(apiBody);
  },{kind:'api',operationId,trigger,onClose:()=>{
    $('.api-modal-meta',apiBody)?.remove();
    if(placeholder.isConnected)placeholder.replaceWith(apiBody);else card.append(apiBody);
  }});
}
function revealSection(section, inset=0) {
  const body=section.closest('#dialog-body');
  if(!body)return;
  // Scroll only the dialog and only when a sticky switch is above its normal position.
  const delta=section.getBoundingClientRect().top-body.getBoundingClientRect().top-inset;
  if(delta<0)body.scrollTop+=delta;
}
function revealResponseCode(scope) {
  const current=$('.response-picker button[aria-pressed="true"]',scope);
  if(!current)return;
  const picker=current.parentElement;
  const bounds=picker.getBoundingClientRect(),code=current.getBoundingClientRect();
  if(code.right>bounds.right)picker.scrollLeft+=code.right-bounds.right;
  else if(code.left<bounds.left)picker.scrollLeft+=code.left-bounds.left;
}
function selectResponse(button) {
  const panel=button.closest('.api-panel');
  const choices=$$('.response-picker button',panel);
  choices.forEach(choice=>choice.setAttribute('aria-pressed',String(choice===button)));
  $$(':scope > .response-body',panel).forEach((body,i)=>{body.hidden=choices[i]!==button;});
  refreshPayloads(panel);
  revealResponseCode(panel);
  revealSection(panel.closest('[data-tabs]'));
}
function selectTab(button) {
  const tabs=button.closest('[data-tabs]');if(!tabs)return;
  $$(':scope > .tab-list > [role="tab"]',tabs).forEach(tab=>{const active=tab===button;tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;});
  $$(':scope > [role="tabpanel"]',tabs).forEach(panel=>{panel.hidden=panel.id!==button.getAttribute('aria-controls');});
  if(tabs.closest('.api-body')) {
    refreshPayloads(tabs);
    revealResponseCode(tabs);
    revealSection(tabs);
  }
}
