import { readFile } from 'node:fs/promises';
import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js/lib/common';
import { classifyCode, classifyText, classifySchema, schemaStats, THRESHOLDS } from './thresholds.mjs';
import { resolveRef } from './openapi.mjs';
import { renderFlow } from './flow-renderer.mjs';
import { FLOW_RULES } from './flow-rules.mjs';
import { THEME_RULES, themeBootSource } from './theme-rules.mjs';
import { STATUS_RULES, statusOf } from './status-rules.mjs';
import { buildAnnotationManifest } from './annotations.mjs';

const rendererAssets = new URL('../../assets/renderer/', import.meta.url);
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const safeSerialize = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const e = escapeHtml;

/** Render only validated, embedded data. Runtime never performs network or filesystem IO. */
export async function renderDocument(model) {
  if (!model.valid) throw new Error('Cannot render an invalid document. Run validate.mjs to inspect diagnostics.');
  const schemas = [], contents = [], contentTemplates = [];
  const annotations = buildAnnotationManifest(model);
  const annotationIcon = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-6 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M7 8h10M7 12h7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
  const annotationButton = (id, title, attributes = '') => `<button type="button" class="annotation-button" data-action="annotation-edit" data-note-target="${e(id)}" aria-label="添加标注：${e(title)}" title="添加标注"${attributes}>${annotationIcon}<span class="annotation-indicator" hidden></span></button>`;
  const md = new MarkdownIt({html: false, linkify: false, typographer: false});
  const resolved = value => {
    if(!value?.$ref)return value;
    let current=value;const seen=new Set(),overrides=[];
    while(current?.$ref&&!seen.has(current.$ref)) {
      seen.add(current.$ref);const siblings={...current};delete siblings.$ref;overrides.push(siblings);current=resolveRef(current.$ref,model.specification);
    }
    if(!current||typeof current!=='object')return current;
    let result={...current};for(const siblings of overrides.reverse())result={...result,...siblings};return result;
  };
  const inline = value => md.renderInline(String(value ?? ''));
  const contentEntry = (content, title, kind = 'code') => {const id = contents.length;contents.push({content: String(content), title, kind});return id;};
  const copyButton = (id, label = '复制') => `<button type="button" data-action="content-copy" data-content-id="${id}">${label}</button>`;
  const openContent = (id, label = '查看完整内容') => `<button type="button" data-action="content-open" data-content-id="${id}">${label}</button>`;
  const highlighted = (content, language) => {
    try {return language && hljs.getLanguage(language) ? hljs.highlight(content, {language, ignoreIllegals: true}).value : e(content);} catch {return e(content);}
  };
  function codeBlock(content, language = '', title = language || '代码') {
    const id = contentEntry(content, title), mode = classifyCode(content);
    const header = `<div class="code-toolbar"><span>${e(title)} · ${String(content).replace(/\n$/, '').split('\n').length} 行</span>${copyButton(id)}</div>`;
    const pre = `<pre><code${language ? ` class="language-${e(language)}"` : ''}>${highlighted(content, language)}</code></pre>`;
    if (mode === 'inline') return `<div class="code-block" data-display="inline">${header}${pre}</div>`;
    const preview = `<div class="code-preview"><pre><code>${highlighted(String(content).split('\n').slice(0, THRESHOLDS.code.previewLines).join('\n'), language)}</code></pre></div>`;
    if (mode === 'collapse') return `<div class="code-block" data-display="collapse">${header}${preview}<details><summary>展开完整代码</summary>${pre}</details></div>`;
    return `<div class="code-block" data-display="modal">${header}${preview}<div class="content-toolbar"><span>完整内容保留在弹窗中</span>${openContent(id)}</div></div>`;
  }
  function descriptionMarkdown(text) {
    const tokens=md.parse(String(text),{});
    for(const token of tokens)if(token.type==='heading_open'||token.type==='heading_close')token.tag=`h${Math.min(6,Number(token.tag.slice(1))+2)}`;
    return md.renderer.render(tokens,md.options,{description:true,fullContent:true});
  }
  function proseExcerpt(text, max = 90) {
    const clean = String(text).replace(/```[\s\S]*?```/g, ' ').replace(/[#>*`_~[\]]/g, '').replace(/\s+/g, ' ').trim();
    return clean.length > max ? `${clean.slice(0, max)}…` : clean;
  }
  function prose(text) {
    const mode = classifyText(text);
    if (mode === 'inline') return descriptionMarkdown(text);
    if (mode === 'collapse') return `<details class="prose-fold" data-display="collapse"><summary><span class="prose-fold-excerpt">${e(proseExcerpt(text, 96))}</span><span class="prose-fold-toggle">展开全文</span></summary><div>${descriptionMarkdown(text)}</div></details>`;
    const id = contentEntry(text, '完整说明', 'markdown');
    const templateId=`content-template-${id}`;contents[id].templateId=templateId;
    contentTemplates.push({id:templateId,html:descriptionMarkdown(text)});
    return `<div class="prose-modal" data-display="modal"><p>${e(proseExcerpt(text, 180))}</p>${openContent(id, '查看完整说明')} ${copyButton(id)}</div>`;
  }
  function schemaView(schema, title = 'JSON Schema') {
    const id = schemas.length;schemas.push({title, value: schema});
    const mode = classifySchema(schema, model.specification), stats = schemaStats(schema, model.specification);
    const toolbar = `<div class="schema-toolbar"><span>${e(title)} · ${stats.fields} 字段</span><div class="button-group"><button type="button" data-action="schema-open" data-schema-id="${id}">查看 Schema</button><button type="button" data-action="schema-copy" data-schema-id="${id}">复制</button></div></div>`;
    if (mode === 'modal') return `<div class="schema-box" data-display="modal">${toolbar}<div class="content-preview">${stats.fields} 个字段 · 嵌套深度 ${stats.depth}。在弹窗中搜索字段、查看树形结构或原始 JSON。</div></div>`;
    const tree = `<div class="schema-tree" data-schema-tree-id="${id}"></div>`;
    return `<div class="schema-box" data-display="${mode}">${toolbar}${tree}</div>`;
  }
  function jsonShape(value) {
    if(value===null)return {type:'null'};
    if(Array.isArray(value))return {type:'array',items:value.length?{oneOf:value.map(jsonShape)}:{}};
    if(typeof value==='object')return {type:'object',properties:Object.fromEntries(Object.entries(value).map(([key,child])=>[key,jsonShape(child)]))};
    return {type:typeof value,description:JSON.stringify(value)};
  }
  function jsonExample(value, title, original) {
    const text=original??JSON.stringify(value,null,2);
    const rank={inline:0,collapse:1,modal:2};
    const schemaMode=classifySchema(jsonShape(value),model.specification),codeMode=classifyCode(text);
    const mode=rank[schemaMode]>rank[codeMode]?schemaMode:codeMode;
    if(mode==='inline')return codeBlock(text,'json',title);
    const id=schemas.length;schemas.push({title,value,kind:'json'});
    const toolbar=`<div class="schema-toolbar"><span>${e(title)}</span><div class="button-group"><button type="button" data-action="schema-open" data-schema-id="${id}">查看 JSON</button><button type="button" data-action="schema-copy" data-schema-id="${id}">复制</button></div></div>`;
    return `<div class="schema-box" data-display="${mode}">${toolbar}${mode==='collapse'?`<div class="schema-tree" data-schema-tree-id="${id}"></div>`:'<div class="content-preview">在弹窗中查看完整 JSON、搜索字段或复制。</div>'}</div>`;
  }
  function requirementMark(required) {
    const label = required ? '必填' : '选填';
    return `<span class="requirement-mark" data-required="${!!required}" role="img" aria-label="${label}" title="${label}">*</span>`;
  }
  function parameterTable(parameters, title, sources) {
    if (!parameters.length) return '';
    const details = parameters.map(parameter => {
      const schema = resolved(parameter.schema);
      const media = Object.entries(parameter.content || {});
      if (schema && (schema.properties || schema.items || ['object','array'].includes(schema.type))) {
        media.unshift(['', {schema:parameter.schema}]);
      }
      return media.map(([type, value]) => {
        const name = type ? `${parameter.name} · ${type}` : parameter.name;
        return `<h3 class="api-section-title">${e(name)}</h3>${mediaBody(value, name)}`;
      }).join('');
    }).join('');
    const heading = title ? `<h3 class="api-section-title">${e(title)}</h3>` : '';
    return `${heading}<div class="table-scroll parameter-table"><table aria-label="${e(title || '请求参数')}"><thead><tr><th>参数名</th>${sources ? '<th>来源</th>' : ''}<th>类型</th><th>说明 / 约束</th></tr></thead><tbody>${parameters.map(parameter => {
      const contentSchema = Object.values(parameter.content || {}).find(media => media && Object.hasOwn(media,'schema'))?.schema;
      const schema = resolved(Object.hasOwn(parameter,'schema') ? parameter.schema : contentSchema !== undefined ? contentSchema : parameter);
      const constraints = ['format','minimum','maximum','minLength','maxLength','pattern','default'].filter(key => schema?.[key] !== undefined).map(key => `${key}: ${typeof schema[key] === 'object' ? JSON.stringify(schema[key]) : schema[key]}`);
      if(Array.isArray(schema?.enum))constraints.push(`enum: ${schema.enum.join(', ')}`);
      const type = typeof schema === 'boolean' ? (schema ? 'any' : 'never') : Array.isArray(schema?.type) ? schema.type.join(' | ') : schema?.type || (schema?.properties ? 'object' : '—');
      return `<tr>
        <td class="parameter-name"><span class="marked-name">${requirementMark(parameter.required)}<code>${e(parameter.name)}</code></span></td>
        ${sources ? `<td class="parameter-source">${e(sources[parameter.in])}</td>` : ''}
        <td class="parameter-type">${e(type)}${schema?.nullable ? ' | null' : ''}</td>
        <td class="parameter-description">${inline(parameter.description || '')}${constraints.length ? `<div class="muted">${e(constraints.join(' · '))}</div>` : ''}</td>
      </tr>`;
    }).join('')}</tbody></table></div>${details}`;
  }
  function authInfo(api) {
    const security = api.security ?? model.specification.security;
    const names = [...new Set((security || []).flatMap(requirement => Object.keys(requirement)))];
    const anonymous = security?.some(requirement => Object.keys(requirement).length === 0);
    const kind = security === undefined ? 'unspecified' : !names.length ? 'public' : anonymous ? 'optional' : 'required';
    const labels = {required: '需要认证', public: '无需认证', optional: '认证可选', unspecified: '认证未声明'};
    const note = kind === 'unspecified' ? '契约没有声明认证要求，接入前确认；不代表接口允许匿名访问。'
      : kind === 'public' ? '契约明确允许匿名访问；业务权限仍以服务端校验为准。'
      : kind === 'optional' ? '契约允许匿名访问，也可提供以下认证信息。'
      : '以下方案满足任意一组即可；同一组内的认证方式需同时提供。';
    const definitions = {...model.specification.securityDefinitions, ...model.specification.components?.securitySchemes};
    const schemes = Object.fromEntries(names.map(name => [name, Object.hasOwn(definitions, name) ? resolved(definitions[name]) : null]));
    return {kind, label: labels[kind], note, security, schemes};
  }
  function authBadge(auth) {
    return `<span class="auth-chip auth-${auth.kind}" title="${e(auth.note)}">${e(auth.label)}</span>`;
  }
  function authDetails(auth) {
    const alternatives = (auth.security || []).filter(requirement => Object.keys(requirement).length).map(requirement =>
      `<li>${Object.entries(requirement).map(([name, scopes]) => `<code>${e(name)}</code>${scopes.length ? `（权限：${e(scopes.join('、'))}）` : ''}`).join(' + ')}</li>`).join('');
    const schemes = Object.entries(auth.schemes).map(([name, scheme]) => {
      if (!scheme) return `<li><code>${e(name)}</code><span class="muted">未内嵌定义，接入前确认。</span></li>`;
      const fields = ['type', 'in', 'name', 'scheme', 'bearerFormat'].filter(key => scheme[key] !== undefined);
      return `<li><strong>${e(name)}</strong><span class="auth-scheme-fields">${fields.map(key => `<span>${e(key)}: <code>${e(scheme[key])}</code></span>`).join('')}</span>${scheme.description ? `<div class="muted">${inline(scheme.description)}</div>` : ''}</li>`;
    }).join('');
    const original = auth.security === undefined ? '' : `<details class="auth-source"><summary>查看认证契约</summary>${codeBlock(JSON.stringify({security: auth.security, schemes: auth.schemes}, null, 2), 'json', '认证契约')}</details>`;
    return `<details class="auth-info"><summary>认证详情</summary><div class="auth-info-body"><p>${e(auth.note)}</p>${alternatives ? `<ul class="auth-alternatives">${alternatives}</ul>` : ''}${schemes ? `<ul class="auth-schemes">${schemes}</ul>` : ''}${original}</div></details>`;
  }
  function parametersPanel(api) {
    const sources = {path: 'Path', query: 'Query', header: 'Header', cookie: 'Cookie', formData: 'Form'};
    const parameters = Object.keys(sources).flatMap(location => (api.parameters || []).filter(parameter => parameter.in === location));
    return parameterTable(parameters, '', sources);
  }
  // API bodies have room for a searchable tree. Standalone code blocks keep their density rules.
  function mediaBody(media, title) {
    if (!media || typeof media !== 'object') return '';
    const hasSchema = Object.hasOwn(media, 'schema');
    const register = entry => schemas.push(entry) - 1;
    const schemaId = hasSchema ? register({title, value: media.schema}) : null;
    const samples = [];
    const addExample = (label, value) => samples.push({label, id: register({title: label || '示例 JSON', value, kind: 'json'})});
    if (Object.hasOwn(media, 'example')) addExample('默认示例', media.example);
    const notes = [];
    for (const [name, raw] of Object.entries(media.examples || {})) {
      const example = resolved(raw);
      if (Object.hasOwn(example || {}, 'value')) addExample(example.summary || name, example.value);
      else notes.push(`<p class="muted">${e(name)}：${e(example?.description || '未内嵌示例内容。')}</p>`);
    }
    if (!hasSchema && !samples.length) return notes.join('');
    const view = (kind, text, active) => hasSchema && samples.length
      ? `<button type="button" data-action="payload-view" data-view="${kind}" aria-pressed="${active}">${text}</button>`
      : `<strong>${text}</strong>`;
    const fields = hasSchema ? schemaStats(media.schema, model.specification).fields : 0;
    const exampleChoice = samples.length > 1
      ? `<select aria-label="选择示例" data-action="choose-example">${samples.map(sample=>`<option value="${sample.id}">${e(sample.label)}</option>`).join('')}</select>`
      : samples.length && samples[0].label !== '默认示例' ? `<span class="example-name">${e(samples[0].label)}</span>` : '';
    function tools(id, kind) {
      return `<button type="button" data-action="schema-copy" data-schema-id="${id}" aria-label="复制 ${kind}" title="${kind === 'Schema' ? '复制原始 Schema，保留引用' : '复制示例 JSON'}">复制<span class="copy-kind"> ${kind}</span></button>
        <button type="button" data-action="schema-open" data-schema-id="${id}" aria-label="查看 ${kind}" title="查看完整 ${kind}">详情</button>`;
    }
    return `<section class="payload" aria-label="${e(title)}">
      <div class="payload-bar">
        <div class="payload-modes">
          ${hasSchema ? view('fields', '字段结构' + (fields ? `<small aria-hidden="true">${fields}</small>` : ''), true) : ''}
          ${samples.length ? view('examples', '示例 JSON', !hasSchema) : ''}
        </div>
        ${hasSchema ? `<div class="payload-tools" data-part="fields">
          <input type="search" placeholder="搜索字段或说明" aria-label="搜索字段或说明">
          <button type="button" data-action="field-expand" title="展开字段分支">展开</button>${tools(schemaId,'Schema')}
        </div>` : ''}
        ${samples.length ? `<div class="payload-tools" data-part="examples"${hasSchema ? ' hidden' : ''}>${exampleChoice}${tools(samples[0].id,'JSON')}</div>` : ''}
      </div>
      ${hasSchema ? `<div data-part="fields" data-fields-id="${schemaId}">
        <div class="schema-tree field-tree"></div>
        <div class="field-results" hidden><div class="schema-results" role="status"></div><div class="field-matches"></div></div>
      </div>` : ''}
      ${samples.length ? `<div class="payload-example" data-part="examples"${hasSchema ? ' hidden' : ''}></div>` : ''}
      ${notes.join('')}
    </section>`;
  }
  function requestPanel(api) {
    const request = resolved(api.requestBody);
    const media = Object.entries(request?.content || {});
    if (!media.length) return '';
    return `<div class="payload-info"><strong class="marked-name">${requirementMark(request.required)}请求体</strong>${media.length === 1 ? `<code>${e(media[0][0])}</code>` : ''}</div>
      ${request.description ? prose(request.description) : ''}${media.map(([type, item])=>
        (media.length > 1 ? `<h3 class="api-section-title">${e(type)}</h3>` : '') + mediaBody(item, `${api.operationId} · 请求体 · ${type}`)
      ).join('')}`;
  }
  function responsePanel(api) {
    const entries = Object.entries(api.responses || {}).map(([status, raw]) => [status, resolved(raw)]);
    if (!entries.length) return '';
    const first = Math.max(0, entries.findIndex(([status]) => /^2/.test(status)));
    const tone = status => /^2/.test(status) ? 'success' : /^[45]/.test(status) ? 'error' : 'other';
    const picker = entries.length > 1 ? `<div class="response-picker" role="group" aria-label="响应状态码">${entries.map(([status, response], i) =>
      `<button type="button" class="http-code http-${tone(status)}" data-action="response-select" aria-pressed="${i === first}" title="${e(response.description)}">${e(status)}</button>`
    ).join('')}</div>` : '';
    const panels = entries.map(([status, response], i) => {
      // openapi.mjs also normalizes Swagger response schemas and examples into content.
      const media = Object.entries(response.content || {});
      const headers = Object.entries(response.headers || {}).map(([name,value])=>({name,...resolved(value)}));
      return `<section class="response-body" aria-label="${e(status)} 响应"${i === first ? '' : ' hidden'}>
        <div class="payload-info">
          ${picker ? '' : `<span class="http-code http-${tone(status)}">${e(status)}</span>`}
          <span>${e(response.description)}</span>${media.length === 1 ? `<code>${e(media[0][0])}</code>` : ''}
        </div>
        ${parameterTable(headers,'响应 Header')}
        ${media.length ? media.map(([type, item]) =>
          (media.length > 1 ? `<h3 class="api-section-title">${e(type)}</h3>` : '') + mediaBody(item, `${api.operationId} · ${status} · ${type}`)
        ).join('') : '<p class="muted">此响应未声明返回体。</p>'}
      </section>`;
    }).join('');
    return picker + panels;
  }
  function businessErrorsPanel(api) {
    return ['x-business-errors','x-error-codes','x-errors'].map(name => {
      const errors = api[name];
      if (errors == null || (typeof errors === 'object' && !Object.keys(errors).length)) return '';
      const standard = Array.isArray(errors) && errors.every(item => item && typeof item === 'object'
        && ['string','number'].includes(typeof item.code)
        && Object.keys(item).every(key => ['code','httpStatus','message','frontend'].includes(key)
          && ['string','number'].includes(typeof item[key])));
      if (!standard) return jsonExample(errors, '业务错误码');
      const id=schemas.push({title:'业务错误码',value:errors,kind:'json'})-1;
      return `<div class="error-list">
        <div class="error-tools"><span>${errors.length} 个业务错误码</span>
          <button type="button" data-action="schema-open" data-schema-id="${id}">查看 JSON</button>
          <button type="button" data-action="schema-copy" data-schema-id="${id}">复制</button>
        </div>
        ${errors.map(item => {
          const code=String(item.httpStatus);
          const status = Object.hasOwn(api.responses || {},code)
            ? `<button type="button" class="http-code" data-action="error-response" data-status="${e(code)}" title="查看 HTTP ${e(code)} 响应">${e(code)} ↗</button>`
            : item.httpStatus === undefined ? '' : `<span class="http-code">${e(code)}</span>`;
          return `<div class="business-error">
            <div>${status}<code>${e(item.code)}</code></div>
            <div><strong>${e(item.message)}</strong>${item.frontend !== undefined ? `<p>${e(item.frontend)}</p>` : ''}</div>
          </div>`;
        }).join('')}
      </div>`;
    }).join('');
  }
  const apiChevron = '<svg class="api-chevron" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="M5 2.5 11 8 5 13.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function apiCard(api) {
    const id = `api-${api.operationId}`;
    const auth = authInfo(api);
    const tabs = [['parameters','参数',parametersPanel(api)],['request','请求体',requestPanel(api)],['responses','响应',responsePanel(api)],['errors','业务错误码',businessErrorsPanel(api)]].filter(([, , content]) => content);
    return `<div class="api-entry"><details class="api-card method-${e(api.method)}" id="${e(id)}" data-operation-id="${e(api.operationId)}"><summary class="api-summary"><span class="method-badge">${e(api.method.toUpperCase())}</span><code class="api-path">${e(api.path)}</code><span class="api-summary-description"><strong>${e(api.summary || api.operationId)}</strong><span class="api-badges">${statusOf(api)?`<span class="status-chip status-${statusOf(api)}" title="${e(STATUS_RULES.items[statusOf(api)].hint)}">${e(STATUS_RULES.items[statusOf(api)].label)}</span>`:''}${authBadge(auth)}</span></span>${apiChevron}</summary><div class="api-body"><div class="api-meta"><div class="api-id">operationId: ${e(api.operationId)}</div>${authDetails(auth)}</div>${api.description?`<div class="api-description">${prose(api.description)}</div>`:''}<div data-tabs="${e(id)}"><div class="tab-list" role="tablist" aria-label="${e(api.summary || api.operationId)} 接口详情">${tabs.map(([key,label],index)=>`<button type="button" id="${e(id)}-tab-${key}" role="tab" aria-selected="${index===0}" aria-controls="${e(id)}-panel-${key}"${index===0?'':' tabindex="-1"'}>${label}</button>`).join('')}</div>${tabs.map(([key,,content],index)=>`<div class="api-panel" id="${e(id)}-panel-${key}" role="tabpanel" aria-labelledby="${e(id)}-tab-${key}"${index===0?'':' hidden'}>${content}</div>`).join('')}</div></div></details>${annotationButton(`api:${api.operationId}`, api.summary)}</div>`;
  }
  let flowIndex = 0;
  let catalogRendered = false;
  md.renderer.rules.fence = (tokens,index,options,env) => {
    const token = tokens[index], language = token.info.trim().toLowerCase();
    if(env?.description)return codeBlock(token.content,language);
    if (language === 'mermaid') return renderFlow(model.flows[flowIndex], model.apis, flowIndex++);
    if (['openapi','swagger'].includes(language)) {
      if(catalogRendered)return '';
      catalogRendered=true;
      return `<div class="api-catalog" data-api-catalog aria-label="接口目录">${model.apis.map(apiCard).join('')}</div>`;
    }
    if (['schema','jsonschema','json-schema'].includes(language)) return schemaView(JSON.parse(token.content), 'JSON Schema');
    if(language==='json')return jsonExample(JSON.parse(token.content),'JSON 示例',token.content);
    return codeBlock(token.content, language);
  };
  // Markdown-it dispatches inline tokens directly to renderInline, not a rule named inline.
  const renderInline = md.renderer.renderInline.bind(md.renderer);
  md.renderer.renderInline = (tokens,options,env) => {
    const firstToken=tokens[0];
    const match=firstToken?.type==='text' && firstToken.content.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?=\s|$)/);
    if(!match)return renderInline(tokens,options,env);
    const labels={NOTE:'说明',TIP:'提示',IMPORTANT:'重要',WARNING:'注意',CAUTION:'警告'};
    const children=tokens.slice();
    if(children[0]?.type==='text'){const first=Object.assign(Object.create(Object.getPrototypeOf(children[0])),children[0]);first.content=first.content.replace(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/,'');children[0]=first;if(!first.content)children.shift();}
    if(children[0]?.type==='softbreak')children.shift();
    return `<span class="admonition-label">${labels[match[1]]}</span><br>${renderInline(children,options,env)}`;
  };
  md.renderer.rules.heading_open = (tokens,index,options,env,self) => {
    if (env.description) return self.renderToken(tokens,index,options);
    const token = tokens[index];
    token.attrSet('class', 'annotatable-heading');
    env.annotationHeading = token.attrGet('id');
    return `${self.renderToken(tokens,index,options)}<span class="heading-content">`;
  };
  md.renderer.rules.heading_close = (tokens,index,options,env,self) => {
    if (env.description) return self.renderToken(tokens,index,options);
    const heading = model.headings.find(item => item.id === env.annotationHeading);
    return `</span>${heading ? annotationButton(`heading:${heading.id}`, heading.text) : ''}${self.renderToken(tokens,index,options)}`;
  };
  md.renderer.rules.image = (tokens,index) => `<span class="image-omitted">[图片 ${e(tokens[index].content || '外部资源')}：离线文档不加载外部图片]</span>`;
  const originalLink = md.renderer.rules.link_open || ((tokens,index,options,env,self)=>self.renderToken(tokens,index,options));
  md.renderer.rules.link_open = (tokens,index,options,env,self)=>{tokens[index].attrSet('rel','noopener noreferrer');return originalLink(tokens,index,options,env,self);};
  md.renderer.rules.table_open = () => '<div class="table-scroll"><table>';
  md.renderer.rules.table_close = () => '</table></div>';
  // Paragraph wrappers use token metadata, preserving lists and inline Markdown semantics.
  md.renderer.rules.paragraph_open = (tokens,index,options,env,self)=>{
    const token=tokens[index], next=tokens[index+1];
    if(token.hidden)return '';
    const text=next?.type==='inline'?next.content:'';const mode=env.fullContent?'inline':classifyText(text);
    if(mode==='inline')return '<p>';
    env.paragraphModes ||= new Map();env.paragraphModes.set(index+2,{mode,text});
    if(mode==='collapse')return `<details class="prose-fold" data-display="collapse"><summary><span class="prose-fold-excerpt">${e(proseExcerpt(text, 96))}</span><span class="prose-fold-toggle">展开全文</span></summary><div><p>`;
    const id=contentEntry(text,'完整说明','text');
    return `<div class="prose-modal" data-display="modal"><p>${e(text.slice(0,200))}…</p>${openContent(id,'查看完整说明')} ${copyButton(id)}<div hidden><p>`;
  };
  md.renderer.rules.paragraph_close = (tokens,index,options,env)=>{
    if(tokens[index].hidden)return '';
    const entry=env.paragraphModes?.get(index);
    return entry?entry.mode==='collapse'?'</p></div></details>':'</p></div></div>':'</p>';
  };
  let body = md.renderer.render(model.tokens, md.options, {});
  body = body.replace(/<table>([\s\S]*?)<\/table>/g, (tableHtml) => {
    const bodyMatch = tableHtml.match(/<tbody>([\s\S]*?)<\/tbody>/);
    if (!bodyMatch) return tableHtml;
    const rows = [...bodyMatch[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(r => [...r[1].matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)].map(c => c[2].trim()));
    if (!rows.length) return tableHtml;
    const colCount = rows[0].length;
    const numCols = new Set();
    for (let c = 0; c < colCount; c++) {
      if (rows.every(r => r[c] !== undefined && /^\d+(?:\.\d+)?%?$/.test(r[c]))) numCols.add(c);
    }
    if (!numCols.size) return tableHtml;
    return tableHtml
      .replace(/<thead>([\s\S]*?)<\/thead>/, (_, head) => `<thead>${head.replace(/<tr>([\s\S]*?)<\/tr>/g, (__, tr) => {
        let i = 0;
        return `<tr>${tr.replace(/<th([^>]*)>/g, (m, attrs) => numCols.has(i++) ? `<th${attrs} class="num-col">` : m)}</tr>`;
      })}</thead>`)
      .replace(/<tbody>([\s\S]*?)<\/tbody>/, (_, tb) => `<tbody>${tb.replace(/<tr>([\s\S]*?)<\/tr>/g, (__, tr) => {
        let i = 0;
        return `<tr>${tr.replace(/<td([^>]*)>([\s\S]*?)<\/td>/g, (m, attrs, inner) => {
          const idx = i++;
          if (!numCols.has(idx)) return m;
          const zero = /^0(?:\.0+)?%?$/.test(inner.trim()) ? ' is-zero' : '';
          return `<td${attrs} class="num-cell${zero}">${inner}</td>`;
        })}</tr>`;
      })}</tbody>`);
  });
  if(!catalogRendered&&model.apis.length)body += `<div class="api-catalog" data-api-catalog aria-label="接口目录">${model.apis.map(apiCard).join('')}</div>`;
  const title=String(model.frontmatter.title);
  const toc=model.headings.map(heading=>`<a href="#${encodeURIComponent(heading.id)}" data-level="${heading.level}">${e(heading.text)}</a>`).join('');
  const settingsIcon = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  const cssFiles=['themes/tokens.css','styles/document.css','styles/components.css','styles/annotations.css','styles/api.css'];
  const runtimeFiles=['components/runtime-core.js','components/runtime-theme.js','components/runtime-schema.js','components/runtime-annotations.js','components/runtime-interactions.js'];
  const [cssParts,runtimeParts]=await Promise.all([Promise.all(cssFiles.map(file=>readFile(new URL(file,rendererAssets),'utf8'))),Promise.all(runtimeFiles.map(file=>readFile(new URL(file,rendererAssets),'utf8')))]);
  const data={source:model.source,annotations,schemas,contents,specification:model.specification,thresholds:THRESHOLDS,flowRules:FLOW_RULES,themeRules:THEME_RULES};
  const darkTokens=cssParts[0].match(/:root\[data-theme="dark"\](\{[^}]+\})/)?.[1];
  if(!darkTokens)throw new Error('Theme token stylesheet is missing its dark token block.');
  const css=cssParts.join('\n')+`\n@media ${THEME_RULES.mediaQuery}{:root:not([data-theme])${darkTokens}}`;
  const runtime=`(()=>{\n${runtimeParts.join('\n')}\n})();`;
  return `<!doctype html>\n<html lang="zh-CN" data-theme-mode="system"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'"><meta name="description" content="${e(model.frontmatter.description)}"><title>${e(title)}</title><script>${themeBootSource()}</script><style>${css}</style></head><body><header class="site-header"><div class="site-brand"><div class="eyebrow">Frontend integration · ${e(model.frontmatter.module)}</div><div class="document-name">${e(title)}</div></div><div class="header-actions"><div class="header-group"><button type="button" class="ghost-button" data-action="source-view">原稿</button><button type="button" class="ghost-button" data-action="source-copy">复制原稿</button></div><div class="header-group"><button type="button" data-action="annotations-open">标注 <span data-annotation-count>0</span></button><button type="button" class="primary-button" data-action="annotations-copy" disabled>复制标注 <span data-annotation-count>0</span></button><button type="button" class="icon-button" data-action="annotation-settings" aria-label="复制设置" title="复制设置">${settingsIcon}</button></div><span id="annotation-storage-warning" class="annotation-storage-warning" role="status" hidden></span><select data-action="theme" aria-label="主题模式"><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></div></header><div class="page-grid"><main class="document" id="main-content"><div class="meta-row"><span class="meta-chip">v${e(model.frontmatter.version)}</span><span class="meta-chip">${model.apis.length} 个接口</span><span class="meta-chip">${model.flows.length} 个业务流程</span><span class="meta-chip">内嵌契约 · 离线可用</span></div>${body}<footer class="document-footer">此文档包含完整 Markdown 原稿与相关接口契约。点击流程图中的接口节点会打开详情弹窗，可查看请求、响应与 Schema。</footer></main><nav class="toc" id="page-toc" aria-label="本页目录"><div class="toc-title">本页目录</div>${toc}</nav></div><button class="toc-mobile" type="button" data-action="toc-toggle" aria-expanded="false" aria-controls="page-toc">本页目录</button><dialog class="modal" id="viewer-dialog" aria-labelledby="dialog-title"><div class="modal-header"><div class="modal-heading"><button type="button" id="dialog-back" class="modal-back" data-action="dialog-back" hidden>返回上层</button><h2 class="modal-title" id="dialog-title">文档详情</h2></div><div class="modal-actions">${annotationButton('', '接口', ' id="dialog-annotation" hidden')}<button type="button" class="modal-close" id="dialog-close" data-action="dialog-close" aria-label="关闭弹窗">×</button></div></div><div class="modal-body" id="dialog-body"></div></dialog><div class="toast" id="feedback" role="status" aria-live="polite" hidden></div>${contentTemplates.map(template=>`<template id="${e(template.id)}">${template.html}</template>`).join('')}<script type="application/json" id="document-data">${safeSerialize(data)}</script><script>${runtime}</script></body></html>\n`;
}
