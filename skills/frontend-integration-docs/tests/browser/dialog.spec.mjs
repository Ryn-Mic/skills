import { test as base, expect } from '@playwright/test';
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseDocument } from '../../scripts/lib/document.mjs';
import { renderDocument } from '../../scripts/lib/render.mjs';
import { fixture } from '../fixtures.mjs';

const directory = fileURLToPath(new URL('../../verification/screenshots/', import.meta.url));
const bodySchema = {
  type: 'object', required: ['status', 'version'],
  properties: {
    status: {type: 'string', enum: ['formal', 'restricted'], description: '目标状态，取自最近一次详情返回的可选状态。'},
    version: {type: 'integer', minimum: 1, description: '最近一次读取的版本号，原样提交，不自行增加。'},
    note: {type: ['string', 'null'], default: null, description: '变更备注。传 null 表示清空，不传表示保持原值。'},
    enabled: {type: 'boolean', default: true, description: '是否启用这次变更。'},
    profile: {type: 'object', description: '补充资料。'.repeat(25), properties: {
      displayName: {type: 'string', description: '服务商展示名称。'},
      labels: {type: 'array', items: {type: 'string'}, description: '用于页面展示的标签列表。'},
    }},
  },
};
const exampleValue = {
  status: 'formal', version: 8, enabled: true, note: null,
  profile: {displayName: '</script><img src=x onerror=alert(1)>', labels: ['正式服务商', '重点服务']},
  records: Array.from({length: 10}, (_, i) => ({id: i, label: `变更记录 ${i}`})),
};
const authRoot = {
  security: [{bearer: []}],
  components: {securitySchemes: {bearer: {type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: '在 Authorization 请求头中携带登录凭据。'}}},
};
const editOperation = {
  parameters: [{name: 'id', in: 'query', description: '服务商标识。', schema: {type: 'string'}}],
  requestBody: {required: true, content: {'application/json': {schema: bodySchema, example: exampleValue}}},
};

const test = base.extend({
  openGuide: async ({page}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'fid-dialog-'));
    try {
      await use(async (operation = {}, root = {}) => {
        const spec = {openapi: '3.1.0', ...root, paths: {'/api/widgets': {post: {
          operationId: 'getWidget', summary: '修改服务商成长状态', description: '提交服务商的目标状态、版本和备注。提交成功后使用响应更新页面。',
          responses: {'200': {description: '提交成功'}}, ...operation,
        }}}};
        const source = fixture({api: JSON.stringify(spec) + '\n', prose: Array.from({length: 25}, () => '页面背景内容，用于验证弹窗滚动时背景保持不动。').join('\n\n')});
        const model = parseDocument(source);
        expect(model.valid, JSON.stringify(model.diagnostics)).toBe(true);
        const file = path.join(dir, 'guide.html');
        await writeFile(file, await renderDocument(model));
        await page.goto(pathToFileURL(file).href);
      });
    } finally { await rm(dir, {recursive: true, force: true}); }
  },
});

async function openApi(page) {
  const node = page.locator('.flow-node[data-operation-id="getWidget"]');
  await node.scrollIntoViewIfNeeded();
  await node.click();
  const dialog = page.locator('#viewer-dialog');
  await expect(dialog).toHaveAttribute('data-view', 'api');
  return dialog;
}

for (const viewport of [{width: 1440, height: 1000}, {width: 390, height: 844}]) {
  test(`background scroll is locked through nested dialogs and restored at ${viewport.width}px`, async ({page, openGuide}) => {
    await page.setViewportSize(viewport);
    await openGuide(editOperation, authRoot);
    const trigger = page.locator('.flow-node[data-operation-id="getWidget"]');
    await trigger.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => ({top: scrollY, x: document.querySelector('.document').getBoundingClientRect().x}));
    const dialog = await openApi(page);
    await expect(page.locator('html')).toHaveClass(/dialog-open/);
    await expect(page.locator('html')).toHaveCSS('overflow-y', 'hidden');
    await page.mouse.move(2, 2);
    await page.mouse.wheel(0, 650);
    await page.waitForTimeout(120);
    expect(await page.evaluate(() => scrollY)).toBe(before.top);
    expect(await page.locator('.document').evaluate(node => node.getBoundingClientRect().x)).toBeCloseTo(before.x, 1);
    await dialog.getByRole('tab', {name: '请求体', exact: true}).click();
    await dialog.locator('[data-action="schema-open"]').first().click();
    await expect(dialog).toHaveAttribute('data-view', 'schema');
    await expect(page.locator('html')).toHaveClass(/dialog-open/);
    await page.locator('#dialog-body').evaluate(node => { node.scrollTop = node.scrollHeight; });
    await page.mouse.move(viewport.width / 2, viewport.height - 80);
    await page.mouse.wheel(0, 650);
    await page.waitForTimeout(120);
    expect(await page.evaluate(() => scrollY)).toBe(before.top);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveAttribute('data-view', 'api');
    await expect(page.locator('html')).toHaveClass(/dialog-open/);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(page.locator('html')).not.toHaveClass(/dialog-open/);
    expect(await page.evaluate(() => scrollY)).toBe(before.top);
    await expect(trigger).toBeFocused();
    await page.mouse.move(2, 2);
    await page.mouse.wheel(0, -500);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(before.top);
  });
}

test.describe('mobile touch gestures', () => {
  test.use({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});

  test('touch swipes on the backdrop cannot scroll the page until the last dialog closes', async ({page, openGuide}) => {
    await openGuide(editOperation, authRoot);
    const dialog = await openApi(page);
    const before = await page.evaluate(() => scrollY);
    const client = await page.context().newCDPSession(page);
    const swipe = async () => {
      await client.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: 3, y: 600}]});
      for (let step = 1; step <= 8; step++) {
        await client.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: 3, y: 600 - step * 45}]});
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      }
      await client.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    };
    await swipe();
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => scrollY)).toBe(before);
    await dialog.getByRole('tab', {name: '请求体', exact: true}).click();
    await dialog.locator('[data-action="schema-open"]').first().click();
    await swipe();
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => scrollY)).toBe(before);
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).toHaveClass(/dialog-open/);
    await page.keyboard.press('Escape');
    await expect(page.locator('html')).not.toHaveClass(/dialog-open/);
    await swipe();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);
    await client.detach();
  });
});

test('all auth states stay compact while real auth details remain available on demand', async ({page, openGuide}) => {
  const cases = [
    [{}, authRoot, '需要认证', 'required'],
    [{security: []}, authRoot, '无需认证', 'public'],
    [{security: [{}, {bearer: []}]}, authRoot, '认证可选', 'optional'],
    [{}, {}, '认证未声明', 'unspecified'],
  ];
  const colors = new Set();
  for (const [operation, root, label, kind] of cases) {
    await openGuide(operation, root);
    const dialog = await openApi(page);
    const badge = dialog.locator('.api-modal-meta .auth-chip');
    await expect(badge).toHaveText(label);
    await expect(badge).toHaveClass(new RegExp(`auth-${kind}`));
    colors.add(await badge.evaluate(node => getComputedStyle(node).color));
    const auth = dialog.locator('.auth-info');
    await expect(auth).not.toHaveAttribute('open', '');
    await expect(dialog.getByRole('heading', {name: '安全要求', exact: true})).toHaveCount(0);
    await expect(dialog.getByRole('tab', {name: '参数', exact: true})).toHaveCount(0);
    if (kind === 'required') {
      await auth.locator(':scope > summary').click();
      await expect(auth).toContainText('Authorization');
      await expect(auth).toContainText('bearer');
    }
  }
  expect(colors.size).toBe(4);
});

test('empty tabs are absent and keyboard navigation visits only tabs backed by real content', async ({page, openGuide}) => {
  const cases = [
    [{}, ['响应']],
    [{parameters: editOperation.parameters}, ['参数', '响应']],
    [{requestBody: editOperation.requestBody}, ['请求体', '响应']],
    [editOperation, ['参数', '请求体', '响应']],
  ];
  for (const [operation, labels] of cases) {
    await openGuide(operation);
    const dialog = await openApi(page);
    const tabs = dialog.getByRole('tab');
    expect(await tabs.allTextContents()).toEqual(labels);
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await tabs.first().focus();
    await page.keyboard.press('ArrowRight');
    await expect(tabs.nth(labels.length > 1 ? 1 : 0)).toHaveAttribute('aria-selected', 'true');
    await expect(dialog.locator('[role="tabpanel"]:visible')).toHaveCount(1);
  }
});

for (const mode of ['light', 'dark']) {
  test(`JSON viewer spacing, syntax colors and copy remain correct in ${mode} mode and on mobile`, async ({page, openGuide}) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async text => {window.copiedJSON = text;}}});
    });
    await page.emulateMedia({colorScheme: mode});
    await openGuide(editOperation, authRoot);
    const dialog = await openApi(page);
    await dialog.getByRole('tab', {name: '请求体', exact: true}).click();
    await dialog.locator('[data-action="schema-open"]').first().click();
    await dialog.getByRole('button', {name: '展开节点', exact: true}).click();
    const field = dialog.locator('.schema-field').filter({has: page.locator('.schema-key', {hasText: /^profile$/})}).first();
    const layout = await field.evaluate(node => {
      const head = node.querySelector('.schema-field-head').getBoundingClientRect();
      const description = node.querySelector('.schema-description').getBoundingClientRect();
      return {gap: description.top - head.bottom, sameLeft: Math.abs(head.left - description.left) < 1};
    });
    expect(layout.gap).toBeGreaterThanOrEqual(5);
    expect(layout.sameLeft).toBe(true);
    await mkdir(directory, {recursive: true});
    await dialog.screenshot({path: path.join(directory, `dialog-schema-${mode}.png`)});
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveAttribute('data-view', 'api');
    await dialog.getByRole('button', {name: '示例 JSON', exact: true}).click();
    await expect(dialog.locator('.payload-example:visible pre')).toBeVisible();
    await dialog.getByRole('button', {name: '查看 JSON', exact: true}).click();
    await expect(dialog.getByRole('tab', {name: '原始 JSON', exact: true})).toHaveAttribute('aria-selected', 'true');
    await dialog.getByRole('tab', {name: '原始 JSON', exact: true}).click();
    const code = dialog.locator('#schema-json-panel pre code');
    expect(await code.textContent()).toBe(JSON.stringify(exampleValue, null, 2));
    for (const kind of ['key', 'string', 'number', 'literal']) await expect(code.locator(`.json-token-${kind}`).first()).toBeVisible();
    await expect(dialog.locator('img')).toHaveCount(0);
    await dialog.getByRole('button', {name: '复制 JSON', exact: true}).click();
    expect(await page.evaluate(() => window.copiedJSON)).toBe(JSON.stringify(exampleValue, null, 2));
    await expect(dialog.locator('.raw-json')).toHaveCSS('padding-left', '24px');
    await dialog.screenshot({path: path.join(directory, `dialog-json-${mode}.png`)});
    await page.setViewportSize({width: 390, height: 844});
    await expect(dialog.getByRole('button', {name: '复制 JSON', exact: true})).toBeInViewport();
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await expect(dialog.locator('.raw-json')).toHaveCSS('padding-left', '16px');
    await dialog.screenshot({path: path.join(directory, `dialog-json-mobile-${mode}.png`)});
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveAttribute('data-view', 'api');
    await expect(dialog.getByRole('tab', {name: '请求体', exact: true})).toHaveAttribute('aria-selected', 'true');
    await dialog.screenshot({path: path.join(directory, `dialog-api-mobile-${mode}.png`)});
  });
}

const responseWithFields = (description, properties) => ({
  description, content: {'application/json': {schema: {type: 'object', properties}}},
});
const multiResponse = {
  parameters: editOperation.parameters,
  responses: {
    '101': {description: '切换协议'},
    '201': responseWithFields('创建成功', {
      data: {type: 'object', description: '新建记录', required: ['version'], properties: {
        version: {type: 'integer', description: '当前版本号'},
      }},
      ...Object.fromEntries(Array.from({length: 26}, (_, i) => [`field${i}`, {type: 'string', description: `补充字段 ${i}`}])),
    }),
    '409': responseWithFields('版本冲突', {conflictId: {type: 'string', description: '冲突记录标识'}}),
    default: {description: '其他响应'},
  },
};

test('response switcher shows the first 2xx body immediately and keeps HTTP errors in responses', async ({page, openGuide}) => {
  await openGuide(multiResponse);
  const dialog = await openApi(page);
  await expect(dialog.getByRole('tab', {name: '业务错误码'})).toHaveCount(0);
  await dialog.getByRole('tab', {name: '响应', exact: true}).click();
  const status = name => dialog.getByRole('button', {name, exact: true});
  await expect(status('201')).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByText('创建成功', {exact: true})).toBeVisible();
  const field = dialog.getByText('field0', {exact: true});
  await expect(field).toBeVisible();
  await status('409').click();
  await expect(status('409')).toHaveAttribute('aria-pressed', 'true');
  await expect(status('201')).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.getByText('版本冲突', {exact: true})).toBeVisible();
  await expect(dialog.getByText('conflictId', {exact: true})).toBeVisible();
  await expect(field).toBeHidden();
});

test('narrow API dialog searches nested response fields, copies the path and restores the tree', async ({page, openGuide}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async text => {window.copiedPath = text;}}});
  });
  await openGuide(multiResponse);
  const dialog = await openApi(page);
  await dialog.getByRole('tab', {name: '响应', exact: true}).click();
  const search = dialog.getByPlaceholder('搜索字段或说明').filter({visible: true});
  await search.fill('version');
  await expect(dialog).toHaveAttribute('data-view', 'api');
  await expect(dialog.getByText('data.version', {exact: true})).toBeVisible();
  await expect(dialog.getByText('field0', {exact: true})).toBeHidden();
  await dialog.getByRole('button', {name: '复制路径 data.version', exact: true}).click();
  expect(await page.evaluate(() => window.copiedPath)).toBe('data.version');
  await search.clear();
  await expect(dialog.getByText('field0', {exact: true})).toBeVisible();
  expect(await dialog.locator('#dialog-body').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test('changing named examples in place preserves the field filter and copies the current JSON', async ({page, openGuide}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async text => {window.copied = text;}}});
  });
  const sample = {version: 0, note: '</script><img src=x onerror=alert(1)>'};
  await openGuide({requestBody: {content: {'application/json': {schema: bodySchema, examples: {
    first: {summary:'首次提交',value: {version: 1}}, second: {summary:'带备注',value: sample},
  }}}}});
  const dialog=await openApi(page);
  await dialog.getByRole('button',{name:'复制接口路径'}).click();
  expect(await page.evaluate(()=>window.copied)).toBe('/api/widgets');
  await expect(dialog.locator('#feedback')).toBeVisible();
  const search=dialog.getByPlaceholder('搜索字段或说明').filter({visible:true});
  await search.fill('版本号');
  await expect(dialog.locator('.field-matches')).toContainText('version');
  await dialog.getByRole('button',{name:'示例 JSON'}).click();
  const raw=dialog.locator('.payload-example:visible pre');
  await expect(raw).toHaveText(JSON.stringify({version:1},null,2));
  await dialog.getByRole('combobox',{name:'选择示例'}).selectOption({label:'带备注'});
  await expect(raw).toHaveText(JSON.stringify(sample,null,2));
  await expect(dialog.locator('img')).toHaveCount(0);
  await dialog.getByRole('button',{name:'复制 JSON'}).click();
  expect(await page.evaluate(()=>window.copied)).toBe(JSON.stringify(sample,null,2));
  await dialog.getByRole('button',{name:'字段结构'}).click();
  await expect(search).toHaveValue('版本号');
  await expect(dialog).toHaveAttribute('data-view','api');
});

test('response paths omit composition wrappers, keep array and dictionary steps and survive tree changes', async ({page, openGuide}) => {
  const leaf = {type:'object',properties:{'a.b':{type:'string',description:'带点的字段'}}};
  const data = {allOf:[{type:'object',properties:{
    rows:{type:'array',items:leaf}, byId:{type:'object',additionalProperties:leaf},
    tuple:{type:'array',prefixItems:[leaf]},
  }}]};
  await openGuide({responses:{'200':responseWithFields('读取成功',{data})}});
  const dialog=await openApi(page);
  await dialog.getByRole('button',{name:'展开',exact:true}).click();
  for (const path of ['data.rows[]','data.byId[*]','data.tuple[0]']) {
    await expect(dialog.getByRole('button',{name:'复制路径 '+path+'["a.b"]',exact:true})).toBeVisible();
  }
  await dialog.getByRole('button',{name:'收起',exact:true}).click();
  await expect(dialog.getByText('a.b',{exact:true}).first()).toBeHidden();
  const search=dialog.getByPlaceholder('搜索字段或说明');
  await search.fill('带点的字段');
  await expect(dialog.locator('.match-path code')).toHaveText(['data.rows[]["a.b"]','data.byId[*]["a.b"]','data.tuple[0]["a.b"]']);
  await search.clear();
  await expect(dialog.getByText('a.b',{exact:true}).first()).toBeHidden();
});

test('on a narrow screen a business error opens its HTTP response and reveals the selected code', async ({page, openGuide}) => {
  await page.setViewportSize({width:320,height:690});
  const responses=Object.fromEntries([200,400,401,402,403,404,409,422,429,500,502].map(code=>[code,{description:'响应 '+code}]));
  await openGuide({responses,'x-business-errors':[{httpStatus:502,code:'BAD_GATEWAY',message:'无法连接服务',frontend:'稍后重试'}]});
  const dialog=await openApi(page);
  await dialog.getByRole('tab',{name:'业务错误码'}).click();
  await expect(dialog.getByText('稍后重试')).toBeVisible();
  await dialog.getByRole('button',{name:/502/}).click();
  const code=dialog.getByRole('button',{name:'502',exact:true});
  await expect(code).toHaveAttribute('aria-pressed','true');
  await expect(code).toBeInViewport({ratio:0.95});
  await expect(dialog.getByText('响应 502')).toBeVisible();
  await expect(dialog.getByText('此响应未声明返回体。',{exact:true}).filter({visible:true})).toHaveCount(1);
  expect(await dialog.locator('#dialog-body').evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
});

test('long responses keep navigation visible and switch back to the start of the example', async ({page, openGuide}) => {
  await page.setViewportSize({width:390,height:740});
  const operation=structuredClone(multiResponse);
  operation.responses['201'].content['application/json'].example={records:Array.from({length:80},(_,i)=>i)};
  await openGuide(operation);
  const dialog=await openApi(page);
  await dialog.getByRole('tab',{name:'响应',exact:true}).click();
  const body=dialog.locator('#dialog-body');
  await body.evaluate(node=>{node.scrollTop=node.scrollHeight;});
  const view=dialog.getByRole('button',{name:'示例 JSON'});
  await expect(view).toBeInViewport();
  await expect(dialog.getByRole('button',{name:'409'})).toBeInViewport();
  await view.click();
  const toolbar=await dialog.locator('.payload-bar:visible').boundingBox();
  const code=await dialog.locator('.payload-example:visible pre').boundingBox();
  expect(code.y).toBeGreaterThanOrEqual(toolbar.y+toolbar.height-1);
  await dialog.getByRole('button',{name:'409'}).click();
  await expect(dialog.getByText('版本冲突',{exact:true})).toBeInViewport();
});

test('requirement stars label parameters, fields and search results but never JSON examples', async ({page, openGuide}) => {
  await openGuide(editOperation);
  const dialog = await openApi(page);
  const checkMark = async (row, label) => {
    const mark = row.locator('.requirement-mark');
    await expect(mark).toBeVisible();
    await expect(mark).toHaveText('*');
    await expect(mark).toHaveAttribute('aria-label', label);
    await expect(mark).toHaveAttribute('title', label);
  };
  await checkMark(dialog.locator('.parameter-table tbody tr'), '选填');
  await dialog.getByRole('tab', {name: '请求体', exact: true}).click();
  const field = name => dialog.locator('.field-tree .schema-field').filter({has: page.getByText(name, {exact: true})});
  await checkMark(field('status'), '必填');
  await checkMark(field('note'), '选填');
  await dialog.getByPlaceholder('搜索字段或说明').fill('status');
  await checkMark(dialog.locator('.field-matches .schema-match'), '必填');
  await dialog.getByRole('button', {name: '示例 JSON'}).click();
  await dialog.getByRole('button', {name: '查看 JSON', exact: true}).click();
  await dialog.getByRole('tab', {name: '树形视图'}).click();
  await expect(dialog.locator('#schema-tree-panel').getByText('status', {exact: true})).toBeVisible();
  await expect(dialog.locator('#schema-tree-panel .requirement-mark')).toHaveCount(0);
});
