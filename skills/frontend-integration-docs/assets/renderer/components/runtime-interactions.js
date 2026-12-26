function updateFlowScrollHints(panel) {
  const wrap = $('.flow-viewport-wrap', panel), vp = $('.flow-viewport', panel);
  if (!wrap || !vp) return;
  const max = vp.scrollWidth - vp.clientWidth;
  const scrollable = max > 4;
  vp.classList.toggle('is-scrollable', scrollable);
  wrap.dataset.scrollLeft = scrollable && vp.scrollLeft > 4 ? 'true' : 'false';
  wrap.dataset.scrollRight = scrollable && vp.scrollLeft < max - 4 ? 'true' : 'false';
}
function setFlowScale(panel,scale) {
  const svg=$('svg',panel);const width=Number(svg.dataset.naturalWidth),height=Number(svg.dataset.naturalHeight);
  const zoom=docData.flowRules.viewport.zoom;
  const value=Math.max(zoom.minimum,Math.min(zoom.maximum,scale));panel.dataset.scale=String(value);svg.setAttribute('width',String(Math.round(width*value)));svg.setAttribute('height',String(Math.round(height*value)));$('.flow-scale',panel).textContent=`${Math.round(value*100)}%`;
  updateFlowScrollHints(panel);
}
function fitFlow(panel) {const svg=$('svg',panel),zoom=docData.flowRules.viewport.zoom;setFlowScale(panel,Math.min(zoom.fitMaximum,($('.flow-viewport',panel).clientWidth-zoom.fitPadding)/Number(svg.dataset.naturalWidth)));}
function toggleFlowFullscreen(panel) {
  const button=$('[data-action="flow-fullscreen"]',panel);
  if(document.fullscreenElement===panel){document.exitFullscreen?.();return;}
  if(panel.classList.contains('is-fullscreen')){panel.classList.remove('is-fullscreen');button.textContent='全屏';return;}
  if(panel.requestFullscreen){panel.requestFullscreen().catch(()=>{panel.classList.add('is-fullscreen');button.textContent='退出全屏';});}
  else{panel.classList.add('is-fullscreen');button.textContent='退出全屏';}
}
const actions={
  'source-copy':()=>copyText(docData.source),
  'source-view':showSource,
  'source-select-all':()=>{const input=$('#markdown-source');input?.focus();input?.select();},
  'dialog-close':closeDialog,
  'dialog-back':closeDialog,
  'content-open':button=>showContent(Number(button.dataset.contentId)),
  'content-copy':button=>copyText(docData.contents[Number(button.dataset.contentId)]?.content||''),
  'schema-open':button=>showSchema(Number(button.dataset.schemaId)),
  'schema-copy':button=>copyText(JSON.stringify(docData.schemas[Number(button.dataset.schemaId)]?.value,null,2)),
  'response-select':selectResponse,
  'error-response':button=>{
    const tabs=button.closest('[data-tabs]');
    const target=$('.tab-list > [aria-controls$="-panel-responses"]',tabs);
    selectTab(target);
    const status=$$('.response-picker button',tabs).find(item=>item.textContent===button.dataset.status);
    if(status)selectResponse(status);
    (status||target).focus({preventScroll:true});
    if(!tabs.closest('#dialog-body'))target.scrollIntoView({block:'center'});
  },
  'payload-view':switchPayload,
  'field-expand':expandPayload,
  'field-copy':button=>copyText(button.dataset.path),
  'api-open':button=>openApi(button.dataset.operationId,button),
  'annotation-edit':button=>showAnnotationEditor(button.dataset.noteTarget||button.dataset.annotationId),
  'annotation-delete':button=>deleteAnnotation(button.dataset.annotationId),
  'annotation-locate':button=>locateAnnotation(button.dataset.annotationId),
  'annotations-open':showAnnotations,
  'annotations-copy':copyAnnotations,
  'annotation-settings':showAnnotationSettings,
  'toc-toggle':button=>{const open=$('#page-toc').classList.toggle('is-open');button.setAttribute('aria-expanded',String(open));},
  'zoom-in':button=>{const panel=button.closest('[data-flow]');setFlowScale(panel,(Number(panel.dataset.scale)||docData.flowRules.viewport.naturalScale)*docData.flowRules.viewport.zoom.step);},
  'zoom-out':button=>{const panel=button.closest('[data-flow]');setFlowScale(panel,(Number(panel.dataset.scale)||docData.flowRules.viewport.naturalScale)/docData.flowRules.viewport.zoom.step);},
  'flow-reset':button=>setFlowScale(button.closest('[data-flow]'),docData.flowRules.viewport.naturalScale),
  'flow-fit':button=>fitFlow(button.closest('[data-flow]')),
  'flow-fullscreen':button=>toggleFlowFullscreen(button.closest('[data-flow]'))
};
document.addEventListener('click',event=>{
  const action=event.target.closest('[data-action]');
  if(action&&actions[action.dataset.action]){event.preventDefault();actions[action.dataset.action](action);return;}
  const tab=event.target.closest('[role="tab"]');if(tab)selectTab(tab);
  const toc=event.target.closest('#page-toc a');if(toc){$('#page-toc').classList.remove('is-open');$('[data-action="toc-toggle"]').setAttribute('aria-expanded','false');}
});
document.addEventListener('change',event=>{
  const select=event.target.closest('select[data-action="theme"]');
  if(select)setThemeMode(select.value);
  if(event.target.matches('[data-action="choose-example"]'))chooseExample(event.target);
});
document.addEventListener('input',event=>{
  if(event.target.matches('.payload input[type="search"]'))filterPayload(event.target);
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&$('#viewer-dialog').open){event.preventDefault();event.stopPropagation();closeDialog();return;}
  const action=event.target.closest('[data-action]');
  if(action&&action.tagName.toLowerCase()==='g'&&(event.key==='Enter'||event.key===' ')){event.preventDefault();actions[action.dataset.action]?.(action);}
  if(event.key==='Escape'&&!$('#viewer-dialog').open){if(document.fullscreenElement)document.exitFullscreen?.().catch(()=>{});$$('.flow-panel.is-fullscreen').forEach(panel=>{panel.classList.remove('is-fullscreen');$('[data-action="flow-fullscreen"]',panel).textContent='全屏';});$('#page-toc').classList.remove('is-open');}
  const tab=event.target.closest('[role="tab"]');
  if(tab&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
    event.preventDefault();const list=$$('[role="tab"]',tab.parentElement),index=list.indexOf(tab);const next=event.key==='Home'?0:event.key==='End'?list.length-1:(index+(event.key==='ArrowRight'?1:-1)+list.length)%list.length;selectTab(list[next]);list[next].focus();
  }
});
$('#viewer-dialog').addEventListener('cancel',event=>{event.preventDefault();closeDialog();});
$('#viewer-dialog').addEventListener('close',cleanupClosedDialog);
$('#viewer-dialog').addEventListener('click',event=>{if(event.target===event.currentTarget){const box=event.currentTarget.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)closeDialog();}});
document.addEventListener('fullscreenchange',()=>{$$('[data-flow]').forEach(panel=>$('[data-action="flow-fullscreen"]',panel).textContent=document.fullscreenElement===panel?'退出全屏':'全屏');});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initializeTheme,{once:true});else initializeTheme();
initializeAnnotations();
initializeSchemaTrees();
$$('.api-card').forEach(card=>card.addEventListener('toggle',()=>{
  if(card.open){refreshPayloads(card);revealResponseCode(card);}
}));
$$('[data-flow]').forEach(panel=>{
  panel.dataset.scale=String(docData.flowRules.viewport.naturalScale);
  if(docData.flowRules.viewport.automaticFit)fitFlow(panel);
  const vp=$('.flow-viewport',panel);
  if(vp){
    vp.addEventListener('scroll',()=>updateFlowScrollHints(panel),{passive:true});
    let drag=null;
    vp.addEventListener('pointerdown',event=>{
      if(event.button!==0||event.target.closest('.flow-api')||!vp.classList.contains('is-scrollable'))return;
      drag={id:event.pointerId,x:event.clientX,scrollLeft:vp.scrollLeft};
      vp.classList.add('is-dragging');
      vp.setPointerCapture?.(event.pointerId);
    });
    vp.addEventListener('pointermove',event=>{
      if(!drag||event.pointerId!==drag.id)return;
      vp.scrollLeft=drag.scrollLeft-(event.clientX-drag.x);
    });
    const endDrag=event=>{
      if(!drag||(event.pointerId!==undefined&&event.pointerId!==drag.id))return;
      drag=null;vp.classList.remove('is-dragging');
    };
    vp.addEventListener('pointerup',endDrag);vp.addEventListener('pointercancel',endDrag);
  }
  updateFlowScrollHints(panel);
});
window.addEventListener('resize',()=>{$$('[data-flow]').forEach(updateFlowScrollHints);},{passive:true});
const decodeHash=value=>{try{return decodeURIComponent(value.replace(/^#/,''));}catch(_){return value.replace(/^#/,'');}};
if('IntersectionObserver' in window) {
  const headings=$$('.document h1[id],.document h2[id],.document h3[id],.document h4[id],.document h5[id],.document h6[id]');
  const visible=new Set();
  const observer=new IntersectionObserver(entries=>{for(const entry of entries){if(entry.isIntersecting)visible.add(entry.target);else visible.delete(entry.target);}const current=headings.filter(heading=>visible.has(heading))[0];if(current)$$('#page-toc a').forEach(link=>{const active=decodeHash(link.hash)===current.id;link.classList.toggle('active',active);if(active)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');});},{rootMargin:'-5% 0px -65% 0px',threshold:0});
  headings.forEach(heading=>observer.observe(heading));
}
window.addEventListener('hashchange',()=>{const id=decodeHash(location.hash);$$('#page-toc a').forEach(link=>link.classList.toggle('active',decodeHash(link.hash)===id));});
