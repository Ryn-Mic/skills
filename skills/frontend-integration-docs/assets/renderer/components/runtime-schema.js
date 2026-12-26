function jsonCode(value) {
  const text=JSON.stringify(value,null,2);
  const pre=element('pre','raw-json'),code=element('code','language-json');
  // Tokenize JSON strings, numbers and literals; text nodes keep hostile values inert.
  const tokens=/"(?:\\.|[^"\\])*"(?:\s*:)?|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\b(?:true|false|null)\b/g;
  let offset=0;
  for(const match of text.matchAll(tokens)) {
    code.append(document.createTextNode(text.slice(offset,match.index)));
    const token=match[0];
    const kind=token.startsWith('"')?(token.endsWith(':')?'key':'string'):/^(?:true|false|null)$/.test(token)?'literal':'number';
    code.append(element('span',`json-token-${kind}`,token));
    offset=match.index+token.length;
  }
  code.append(document.createTextNode(text.slice(offset)));pre.append(code);
  return pre;
}
// Example values describe data, not the contract's required or optional fields.
const exampleMembers=Symbol('exampleMembers');
function jsonTreeSchema(value) {
  if(value===null)return {type:'null',description:'null'};
  if(Array.isArray(value))return {type:'array',[exampleMembers]:value.map((child,index)=>[`[${index}]`,jsonTreeSchema(child)])};
  if(typeof value==='object')return {type:'object',[exampleMembers]:Object.entries(value).map(([name,child])=>[name,jsonTreeSchema(child)])};
  return {type:typeof value,description:JSON.stringify(value)};
}
function resolveSchemaRef(ref) {
  if(typeof ref!=='string'||!ref.startsWith('#/'))return null;
  let node=docData.specification;
  let parts;
  try {parts=ref.slice(2).split('/').map(p=>decodeURIComponent(p).replace(/~1/g,'/').replace(/~0/g,'~'));}catch(_){return null;}
  for(const part of parts) {
    if(!node||!Object.hasOwn(node,part))return null;
    node=node[part];
  }
  return node;
}
function schemaPresentation(schema) {
  if(!schema||typeof schema!=='object'||!schema.$ref)return schema;
  let current=schema;const seen=new Set(),overrides=[];
  while(current?.$ref&&!seen.has(current.$ref)) {
    seen.add(current.$ref);const next=resolveSchemaRef(current.$ref);if(!next)break;
    const siblings={...current};delete siblings.$ref;overrides.push(siblings);current=next;
  }
  let value={...current};for(const siblings of overrides.reverse())value={...value,...siblings};return value;
}
function schemaType(schema) {
  schema=schemaPresentation(schema);
  if(schema===true)return 'any';if(schema===false)return 'never';
  if(!schema||typeof schema!=='object')return typeof schema;
  const type=Array.isArray(schema.type)?schema.type.join(' | '):schema.type||(schema.properties?'object':schema.items?'array':schema.$ref?'$ref':schema.oneOf?'oneOf':schema.anyOf?'anyOf':schema.allOf?'allOf':'any');
  return type+(schema.nullable?' | null':'')+(schema.format?` · ${schema.format}`:'');
}
function schemaChildren(schema, refs) {
  if(!schema||typeof schema!=='object')return [];
  if(schema[exampleMembers])return schema[exampleMembers].map(([name,child])=>({name,schema:child,refs}));
  let current=schema;const overrides=[];let cycleRef=null;
  refs=new Set(refs);
  while(current?.$ref) {
    const ref=current.$ref;
    if(refs.has(ref)){cycleRef=ref;const own={...current};delete own.$ref;current=own;break;}
    const resolved=resolveSchemaRef(ref);
    if(!resolved)return [{name:'无法解析引用',schema:{description:ref},cycle:true,refs}];
    refs.add(ref);const siblings={...current};delete siblings.$ref;overrides.push(siblings);current=resolved;
  }
  current={...current};for(const siblings of overrides.reverse())current={...current,...siblings};
  const children=[];
  if(current.properties&&typeof current.properties==='object')for(const [name,child] of Object.entries(current.properties))children.push({name,property:true,schema:child,required:Array.isArray(current.required)&&current.required.includes(name),refs});
  if(current.items!==undefined)children.push({name:'items[]',arrayItem:true,schema:current.items,refs});
  for(const kind of ['oneOf','anyOf','allOf','prefixItems'])if(Array.isArray(current[kind]))current[kind].forEach((child,index)=>children.push({name:`${kind}[${index+1}]`,tupleIndex:kind==='prefixItems'?index:undefined,schema:child,refs}));
  for(const kind of ['additionalProperties','not','if','then','else','contains'])if(current[kind]&&typeof current[kind]==='object')children.push({name:kind,schema:current[kind],refs});
  if(cycleRef)children.push({name:'↻ 循环引用',schema:{description:cycleRef},cycle:true,refs});
  return children;
}
function markedName(node,required) {
  if(typeof required!=='boolean')return node;
  const wrap=element('span','marked-name');
  const mark=element('span','requirement-mark','*');
  mark.dataset.required=String(required);
  mark.title=required?'必填':'选填';
  mark.setAttribute('role','img');
  mark.setAttribute('aria-label',mark.title);
  wrap.append(mark,node);
  return wrap;
}
function schemaLabel(name,schema,required,cycle=false) {
  schema=schemaPresentation(schema);
  const label=element('span','schema-field');
  const head=element('span','schema-field-head');head.append(markedName(element('span',cycle?'schema-cycle':'schema-key',name),required));
  if(!cycle)head.append(element('span','schema-type',schemaType(schema)));
  label.append(head);
  if(schema?.description)label.append(element('span','schema-description',schema.description));
  return label;
}
function appendConstraints(host,schema) {
  schema=schemaPresentation(schema);
  if(!schema||typeof schema!=='object')return;
  const values=[];
  for(const key of ['minimum','maximum','exclusiveMinimum','exclusiveMaximum','multipleOf','minLength','maxLength','pattern','minItems','maxItems','uniqueItems','minProperties','maxProperties','readOnly','writeOnly','deprecated','default','const']) {
    if(schema[key]!==undefined)values.push(`${key}: ${typeof schema[key]==='object'?JSON.stringify(schema[key]):String(schema[key])}`);
  }
  if(values.length)host.append(element('div','schema-constraints',values.join(' · ')));
  if(Array.isArray(schema.enum)) {const enums=element('div','schema-constraints');enums.append(element('span','','enum: '));schema.enum.forEach(value=>enums.append(element('span','schema-enum',JSON.stringify(value))));host.append(enums);}
}
// Display the JSON path, leaving composition nodes (e.g. allOf) out of the wire format.
function childPath(parent, child) {
  if (child.tupleIndex!==undefined)return parent+'['+child.tupleIndex+']';
  if (child.arrayItem || (!child.property && child.name==='contains')) return parent+'[]';
  if (!child.property) return child.name==='additionalProperties'?parent+'[*]':parent;
  if (!/^[A-Za-z_$][\w$]*$/.test(child.name)) return parent+'['+JSON.stringify(child.name)+']';
  return parent ? parent+'.'+child.name : child.name;
}
function pathButton(path) {
  const button=element('button','field-copy');
  button.type='button';button.dataset.action='field-copy';button.dataset.path=path;
  button.setAttribute('aria-label','复制路径 '+path);
  button.title='复制路径 '+path;
  return button;
}
// Keep branches with their own constraints, choices or overlapping keys explicit.
// Disjoint allOf objects can be read as one group of fields in the compact view.
function inlineChildren(children) {
  if(!children.length || !children.every(child=>!child.property && /^allOf\[/.test(child.name)))return children;
  const flat=[],seen=new Set();
  for(const group of children) {
    const schema=schemaPresentation(group.schema);
    if(schema?.type!=='object' || !schema.properties
      || Object.keys(schema).some(key=>!['type','properties','required'].includes(key))
      || (schema.required||[]).some(key=>!Object.hasOwn(schema.properties,key)))return children;
    for(const field of schemaChildren(group.schema,group.refs)) {
      if(!field.property || seen.has(field.name))return children;
      seen.add(field.name);flat.push(field);
    }
  }
  return flat.length?flat:children;
}
const loadFieldBranch=new WeakMap();
function createSchemaNode(item,depth=0,expand=false,budget={remaining:1500}) {
  const li=element('li');
  const inline=item.path!==undefined;
  let children=schemaChildren(item.schema,item.refs||new Set());
  if(inline)children=inlineChildren(children);
  // Hide the redundant root row only for plain object wrappers in the compact view.
  const root=inline && depth===0 && schemaPresentation(item.schema);
  if(root && children.length && (!root.type || root.type==='object') &&
    Object.keys(root).every(key=>['type','properties','required','additionalProperties'].includes(key))) {
    li.className='field-root';
  }
  const branch=children.length&&!item.cycle;
  const row=element(branch?'summary':'div',branch?'schema-node-summary':'schema-leaf');
  const label=schemaLabel(item.name,item.schema,item.required,item.cycle);
  if(inline && item.property) $('.schema-field-head',label).append(pathButton(item.path));
  row.append(label);
  budget.remaining--;
  if(!branch){li.append(row);appendConstraints(li,item.schema);return li;}
  const details=element('details');details.append(row);appendConstraints(details,item.schema);
  const list=element('ul','schema-list');let populated=false;
  const populate=(auto=false)=>{
    if(populated)return;populated=true;let offset=0;
    const more=()=>{
      const chunk=children.slice(offset,offset+100);offset+=chunk.length;
      for(const child of chunk) {
        if(inline)child.path=childPath(item.path,child);
        list.append(createSchemaNode(child,depth+1,auto&&expand,budget));
      }
      if(offset<children.length){
        const extra=element('li');const button=element('button','',`显示更多字段（剩余 ${children.length-offset}）`);
        button.type='button';button.addEventListener('click',()=>{extra.remove();more();});
        extra.append(button);list.append(extra);
      }
    };
    more();details.append(list);
  };
  if(inline)loadFieldBranch.set(details,populate);
  details.addEventListener('toggle',()=>{if(details.open)populate();});
  // Limit automatic work only. Users can always open a branch beyond the initial budget.
  const preview=inline && ((depth===1 && item.property && !schemaPresentation(item.schema)?.items)
    || (!item.property && /^allOf\[/.test(item.name)));
  if(depth===0 || (budget.remaining>0 && depth<6 && (expand || preview))) {
    populate(true);details.open=true;
  }
  li.append(details);return li;
}
function renderSchemaTree(host,schema,expand=false) {
  const root={name:schema?.title||'root',schema,refs:new Set()};
  if(host.classList.contains('field-tree'))root.path='';
  const list=element('ul','schema-list');
  list.append(createSchemaNode(root,0,expand));
  host.replaceChildren(list);
}
function schemaSearch(schema,query,inline=false) {
  const results=[],stack=[{path:inline?'':'root',schema,refs:new Set()}];let scanned=0;
  query=query.toLowerCase();
  while(stack.length && scanned++<20000 && results.length<200) {
    const item=stack.pop(),displayed=schemaPresentation(item.schema);
    const haystack=[item.path,displayed?.description,...(Array.isArray(displayed?.enum)?displayed.enum:[])].join(' ').toLowerCase();
    if((!inline||item.property||item.arrayItem)&&haystack.includes(query))results.push(item);
    for(const child of schemaChildren(item.schema,item.refs).reverse()) {
      if(!child.cycle)stack.push({...child,path:inline?childPath(item.path,child):item.path+'.'+child.name});
    }
  }
  return {results,limited:stack.length>0};
}
function showMatches(host,status,schema,query,inline=false) {
  const {results,limited}=schemaSearch(schema,query,inline);
  status.textContent=`匹配 ${results.length} 个字段${limited?'（仅显示部分结果，请细化搜索）':''}`;
  host.replaceChildren();
  for(const item of results) {
    const row=element('div','schema-match');
    const path=element('div','match-path');
    path.append(markedName(element('code','',item.path),item.required));
    if(inline)path.append(pathButton(item.path));
    row.append(path,schemaLabel('',item.schema));
    appendConstraints(row,item.schema);
    host.append(row);
  }
}
function refreshPayloads(scope) {
  for(const payload of $$('.payload',scope)) {
    if(payload.closest('[hidden]'))continue;
    const fields=$('[data-fields-id]',payload);
    if(fields && !fields.hidden) {
      const tree=$('.field-tree',fields);
      if(!tree.firstChild) {
        renderSchemaTree(tree,docData.schemas[fields.dataset.fieldsId].value);
        updateFieldToggle(payload);
        let scheduled=false;
        tree.addEventListener('toggle',()=>{
          if(!scheduled)requestAnimationFrame(()=>{scheduled=false;updateFieldToggle(payload);});
          scheduled=true;
        },true);
      }
    } else {
      const host=$('.payload-example',payload);
      const id=$('[data-part="examples"] [data-action="schema-copy"]',payload).dataset.schemaId;
      if(host.dataset.exampleId!==id) {
        host.replaceChildren(jsonCode(docData.schemas[id].value));
        host.dataset.exampleId=id;
      }
    }
  }
}
function revealPayload(payload) {
  const tools=$('.payload-bar',payload);
  const offset=getComputedStyle(tools).top;
  revealSection(payload,parseFloat(offset)||0);
}
function updateFieldToggle(payload) {
  const button=$('[data-action="field-expand"]',payload);
  const branches=$$('.field-tree details:not(.field-root > details)',payload);
  button.hidden=!branches.length;
  const open=button.dataset.partial==='true' || (branches.length && branches.every(branch=>branch.open));
  button.textContent=open?'收起':'展开';
  button.title=open?'收起字段分支':'展开字段分支';
}
function filterPayload(input) {
  const fields=$('[data-fields-id]',input.closest('.payload'));
  const query=input.value.trim();
  $('[data-action="field-expand"]',input.closest('.payload')).disabled=!!query;
  $('.field-tree',fields).hidden=!!query;
  $('.field-results',fields).hidden=!query;
  if(query) showMatches($('.field-matches',fields),$('.schema-results',fields),docData.schemas[fields.dataset.fieldsId].value,query,true);
  revealPayload(input.closest('.payload'));
}
function expandPayload(button) {
  const payload=button.closest('.payload'),tree=$('.field-tree',payload);
  const branches=$$('details:not(.field-root > details)',tree);
  if(button.dataset.partial!=='true' && branches.some(branch=>!branch.open)) {
    let remaining=1500;
    // Walk loaded pages without discarding rows added via “显示更多字段”.
    const stack=[$(':scope > ul > li > details',tree)];
    while(stack.length && remaining>0) {
      const branch=stack.pop();
      loadFieldBranch.get(branch)?.();
      branch.open=true;
      remaining-=$$(':scope > ul > li',branch).length;
      stack.push(...$$(':scope > ul > li > details',branch).reverse());
    }
    if(stack.length) {
      button.dataset.partial='true';
      toast('已展开部分字段，可继续打开具体分支');
    }
  } else {
    delete button.dataset.partial;
    for(const node of branches)node.open=false;
  }
  updateFieldToggle(payload);
  revealPayload(payload);
}
function switchPayload(button) {
  const payload=button.closest('.payload');
  for(const mode of $$('[data-action="payload-view"]',payload))mode.setAttribute('aria-pressed',String(mode===button));
  for(const part of $$('[data-part]',payload))part.hidden=part.dataset.part!==button.dataset.view;
  refreshPayloads(payload.parentElement);
  revealPayload(payload);
}
function chooseExample(select) {
  const payload=select.closest('.payload');
  for(const tool of $$('[data-part="examples"] [data-schema-id]',payload))tool.dataset.schemaId=select.value;
  refreshPayloads(payload.parentElement);
  revealPayload(payload);
}
function showSchema(index) {
  const entry=docData.schemas[index];if(!entry)return;const treeValue=entry.kind==='json'?jsonTreeSchema(entry.value):entry.value;state.activeSchema=index;state.schemaExpanded=false;
  openDialog(entry.title||'JSON Schema',body=>{
    const tabs=element('div');tabs.dataset.tabs='schema';
    const tabList=element('div','tab-list');tabList.setAttribute('role','tablist');tabList.setAttribute('aria-label','Schema 视图');
    const treeTab=element('button','','树形视图');treeTab.type='button';treeTab.id='schema-tree-tab';treeTab.setAttribute('role','tab');treeTab.setAttribute('aria-selected','true');treeTab.setAttribute('aria-controls','schema-tree-panel');
    const jsonTab=element('button','','原始 JSON');jsonTab.type='button';jsonTab.id='schema-json-tab';jsonTab.setAttribute('role','tab');jsonTab.setAttribute('aria-selected','false');jsonTab.setAttribute('aria-controls','schema-json-panel');jsonTab.tabIndex=-1;tabList.append(treeTab,jsonTab);
    const treePanel=element('div');treePanel.id='schema-tree-panel';treePanel.setAttribute('role','tabpanel');treePanel.setAttribute('aria-labelledby',treeTab.id);
    const controls=element('div','schema-controls');const search=element('input','schema-search');search.type='search';search.placeholder='搜索字段、描述或枚举';search.setAttribute('aria-label','搜索 Schema 字段');
    const expand=element('button','','展开节点');expand.type='button';const collapse=element('button','','收起节点');collapse.type='button';const copy=element('button','','复制 Schema');copy.type='button';copy.dataset.action='schema-copy';copy.dataset.schemaId=String(index);controls.append(search,expand,collapse,copy);
    const status=element('div','schema-results');status.setAttribute('aria-live','polite');const tree=element('div','schema-tree');tree.dataset.schemaTree='modal';renderSchemaTree(tree,treeValue);treePanel.append(controls,status,tree);
    const rawPanel=element('div');rawPanel.id='schema-json-panel';rawPanel.setAttribute('role','tabpanel');rawPanel.setAttribute('aria-labelledby',jsonTab.id);rawPanel.hidden=true;
    const rawView=element('div','json-view'),rawToolbar=element('div','json-toolbar');
    const rawText=JSON.stringify(entry.value,null,2);
    const rawCopy=element('button','','复制 JSON');rawCopy.type='button';rawCopy.dataset.action='schema-copy';rawCopy.dataset.schemaId=String(index);
    rawToolbar.append(element('span','',`JSON · ${rawText.split('\n').length} 行`),rawCopy);
    rawView.append(rawToolbar,jsonCode(entry.value));rawPanel.append(rawView);
    tabs.append(tabList,treePanel,rawPanel);body.append(tabs);
    if(entry.kind==='json')selectTab(jsonTab);
    expand.addEventListener('click',()=>{search.value='';status.textContent='';renderSchemaTree(tree,treeValue,true);toast('已展开节点；大型树可继续逐层展开');});
    collapse.addEventListener('click',()=>{$$('details',tree).forEach(item=>item.open=false);});
    search.addEventListener('input',()=>{
      const query=search.value.trim();if(!query){status.textContent='';renderSchemaTree(tree,treeValue);return;}
      showMatches(tree,status,treeValue,query);
    });
  },{kind:'schema'});
}
function initializeSchemaTrees() {
  $$('[data-schema-tree-id]').forEach(host=>{const index=Number(host.dataset.schemaTreeId);if(docData.schemas[index]){const entry=docData.schemas[index];renderSchemaTree(host,entry.kind==='json'?jsonTreeSchema(entry.value):entry.value);}});
}
