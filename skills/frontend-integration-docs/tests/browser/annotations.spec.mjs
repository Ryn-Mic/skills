import { test as base, expect } from '@playwright/test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import YAML from 'yaml';
import { parseDocument } from '../../scripts/lib/document.mjs';
import { renderDocument } from '../../scripts/lib/render.mjs';
import { fixture, contract } from '../fixtures.mjs';

const loopFlow = 'flowchart LR\nS((开始))\nA[["API: getWidget"]]\nD{"继续读取？"}\nF((结束))\nS --> A\nA --> D\nD -->|用户重试| A\nD -->|结束| F';
const counter = page => page.locator('header [data-action="annotations-open"] [data-annotation-count]');
const apiEntryButton = page => page.locator('.api-entry>.annotation-button').first();
const headingButton = page => page.locator('main .annotatable-heading>.annotation-button').first();
const dialog = page => page.locator('#viewer-dialog');
const test = base.extend({
  guide: async ({page}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'fid-annotations-browser-'));
    let original;
    try {
      const write = async ({sourcePath = '/project/docs/组件联调.md', revision = ''} = {}) => {
        const spec = YAML.parse(contract);
        const operation = spec.paths['/api/widgets/{id}'].get;
        operation.description = Array.from({length: 28}, (_, i) => `业务说明 ${i + 1}：保留用户输入，使用服务端返回的最新版本。`).join('\n\n');
        operation.requestBody = {content: {'application/json': {schema: {type: 'object', properties: Object.fromEntries(Array.from({length: 55}, (_, i) => [`field${i}`, {type: 'string', description: `第 ${i} 个字段，用于验证长内容的实际滚动。`}]))}, example: {records: Array.from({length: 60}, (_, i) => ({id: i, label: `数据 ${i}`}))}}}};
        original = fixture({api: YAML.stringify(spec), flow: loopFlow, prose: Array.from({length: 35}, (_, i) => `正文段落 ${i}：源稿保持完整，标注不会写入业务内容。`).join('\n\n')}) + revision;
        const model = parseDocument(original, {file: sourcePath});
        expect(model.valid, JSON.stringify(model.diagnostics)).toBe(true);
        const file = path.join(dir, 'guide.html');
        await writeFile(file, await renderDocument(model));
        await page.goto(pathToFileURL(file).href);
      };
      await use({write, source: () => original});
    } finally { await rm(dir, {recursive: true, force: true}); }
  },
});

async function saveNote(page, button, text) {
  await button.click();
  await expect(dialog(page)).toHaveAttribute('data-view', 'annotation');
  await page.getByRole('textbox', {name: '标注内容', exact: true}).fill(text);
  await page.getByRole('button', {name: '保存标注', exact: true}).click();
}
async function openApi(page) {
  await page.locator('.flow-node[data-operation-id="getWidget"]').click();
  await expect(dialog(page)).toHaveAttribute('data-view', 'api');
}
async function wheelInside(page, locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 220));
  await page.mouse.wheel(0, 420);
}

test('title and API annotations share context across page cards, dialogs and Markdown copy', async ({page, guide}) => {
  const network = [], errors = [];
  page.on('request', request => {if (/^https?:/.test(request.url())) network.push(request.url());});
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async text => {window.annotationCopy = text;}}});});
  await guide.write();
  await expect(page.locator('header [data-action="annotations-copy"]')).toBeDisabled();
  await saveNote(page, headingButton(page), '请调整本章的说明层次。');
  await expect(counter(page)).toHaveText('1');
  const card = page.locator('.api-card').first();
  await saveNote(page, apiEntryButton(page), '补充版本冲突的处理。');
  await expect(card).not.toHaveAttribute('open', '');
  await expect(counter(page)).toHaveText('2');
  await openApi(page);
  await expect(page.locator('#dialog-annotation')).toHaveClass(/has-annotation/);
  await page.locator('#dialog-annotation').click();
  await expect(page.getByRole('textbox', {name: '标注内容'})).toHaveValue('补充版本冲突的处理。');
  await page.getByRole('textbox', {name: '标注内容'}).fill('版本冲突时保留输入，不自动重放。');
  await page.getByRole('button', {name: '保存标注', exact: true}).click();
  await expect(dialog(page)).toHaveAttribute('data-view', 'api');
  await page.keyboard.press('Escape');
  await expect(counter(page)).toHaveText('2');
  await page.locator('header [data-action="annotations-copy"]').click();
  const copied = await page.evaluate(() => window.annotationCopy);
  expect(copied).toContain('/project/docs/组件联调.md');
  expect(copied).toMatch(/源稿位置：L\d+/);
  expect(copied).toContain('operationId：getWidget');
  expect(copied).toContain('版本冲突时保留输入，不自动重放。');
  expect(copied).toContain('请调整本章的说明层次。');
  expect(copied).toMatch(/sha256:[a-f0-9]{64}/);
  expect(await page.locator('#document-data').evaluate(node => JSON.parse(node.textContent).source)).toBe(guide.source());
  expect(network).toEqual([]);expect(errors).toEqual([]);
});

test('annotations restore after refresh, isolate source versions and support overview editing and deletion', async ({page, guide}) => {
  await guide.write();
  await saveNote(page, headingButton(page), '长期保留的标注。');
  await page.reload();
  await expect(counter(page)).toHaveText('1');
  await expect(headingButton(page)).toHaveClass(/has-annotation/);
  await page.locator('header [data-action="annotations-open"]').click();
  await expect(dialog(page)).toContainText('长期保留的标注。');
  await page.getByRole('button', {name: '编辑', exact: true}).click();
  await page.getByRole('textbox', {name: '标注内容'}).fill('更新后的标注。');
  await page.getByRole('button', {name: '保存标注', exact: true}).click();
  await expect(dialog(page)).toHaveAttribute('data-view', 'annotations');
  await expect(dialog(page).locator('.annotation-text')).toHaveText('更新后的标注。');
  await page.keyboard.press('Escape');
  await guide.write({revision: '\n新增版本说明。\n'});
  await expect(counter(page)).toHaveText('0');
  await guide.write({sourcePath: '/project/docs/另一个文档.md'});
  await expect(counter(page)).toHaveText('0');
  await guide.write();
  await expect(counter(page)).toHaveText('1');
  await page.locator('header [data-action="annotations-open"]').click();
  await page.getByRole('button', {name: '删除', exact: true}).click();
  await expect(dialog(page)).toContainText('还没有标注');
  await page.keyboard.press('Escape');
  await expect(counter(page)).toHaveText('0');
});

test('copy settings validate placeholders and optionally include the exact full source without recursive substitution', async ({page, guide}) => {
  await page.addInitScript(() => {Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async text => {window.annotationCopy = text;}}});});
  await guide.write();
  await saveNote(page, headingButton(page), '保留字面文本 {{source}}，不要二次替换。');
  await page.locator('header [data-action="annotation-settings"]').click();
  const template = page.getByRole('textbox', {name: '提示词模板', exact: true});
  await template.fill('缺少位置 {{source}} {{annotations}}');
  await page.getByRole('button', {name: '保存设置', exact: true}).click();
  await expect(dialog(page).getByRole('alert')).toContainText('{{locations}}');
  await template.fill('自定义修改请求\n{{source}}\n{{locations}}\n{{annotations}}');
  await page.getByRole('checkbox').check();
  expect(await page.getByRole('textbox', {name: '最终复制内容预览'}).inputValue()).toContain(guide.source());
  await page.getByRole('button', {name: '保存设置', exact: true}).click();
  await page.locator('header [data-action="annotations-copy"]').click();
  const text = await page.evaluate(() => window.annotationCopy);
  expect(text.startsWith('自定义修改请求')).toBe(true);
  expect(text).toContain(guide.source());
  expect(text).toContain('保留字面文本 {{source}}，不要二次替换。');
  await page.reload();
  await page.locator('header [data-action="annotation-settings"]').click();
  await expect(page.getByRole('textbox', {name: '提示词模板'})).toHaveValue('自定义修改请求\n{{source}}\n{{locations}}\n{{annotations}}');
});

test('annotation controls support keyboard use, dark mobile layout and inert annotation text', async ({page, guide}) => {
  await page.emulateMedia({colorScheme: 'dark'});
  await page.setViewportSize({width: 390, height: 844});
  await guide.write();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await headingButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveAttribute('data-view', 'annotation');
  const input = page.getByRole('textbox', {name: '标注内容'});
  const text = '<img src=x onerror="window.annotationPwned=1">\n中文标注与键盘操作。';
  await input.fill(text);
  const colors = await input.evaluate(node => ({text: getComputedStyle(node).color, background: getComputedStyle(node).backgroundColor}));
  expect(colors.text).not.toBe(colors.background);
  await page.getByRole('button', {name: '保存标注', exact: true}).focus();
  await page.keyboard.press('Enter');
  await expect(headingButton(page)).toBeFocused();
  await page.locator('header [data-action="annotations-open"]').click();
  await expect(dialog(page).locator('.annotation-text')).toHaveText(text);
  await expect(dialog(page).getByRole('button', {name: '复制标注', exact: true})).toBeInViewport();
  await expect(page.locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => window.annotationPwned)).toBeUndefined();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('blocked local storage and clipboard keep session annotations and provide manual Markdown copy', async ({page, guide}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {configurable: true, get() {throw new Error('storage denied');}});
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async () => {throw new Error('clipboard denied');}}});
    document.execCommand = () => false;
  });
  await guide.write();
  await expect(page.locator('#annotation-storage-warning')).toBeVisible();
  await saveNote(page, headingButton(page), '不要丢失的标注。');
  await page.locator('header [data-action="annotations-copy"]').click();
  await expect(dialog(page)).toHaveAttribute('data-view', 'manual-copy');
  const text = await page.getByRole('textbox', {name: '手动复制内容'}).inputValue();
  expect(text).toContain('不要丢失的标注。');
  expect(text).toContain('/project/docs/组件联调.md');
  await page.keyboard.press('Escape');
  await expect(counter(page)).toHaveText('1');
});

test('blank notes cannot be saved and dirty edits are not silently discarded', async ({page, guide}) => {
  await guide.write();
  await headingButton(page).click();
  await page.getByRole('button', {name: '保存标注', exact: true}).click();
  await expect(dialog(page).getByRole('alert')).toContainText('请输入标注内容');
  const input = page.getByRole('textbox', {name: '标注内容'});
  await input.fill('尚未保存');
  page.once('dialog', prompt => prompt.dismiss());
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('尚未保存');
  page.once('dialog', prompt => prompt.accept());
  await page.keyboard.press('Escape');
  await expect(dialog(page)).not.toBeVisible();
  await expect(counter(page)).toHaveText('0');
});

for (const width of [1440, 390]) {
  test(`sticky actions, loop links and wheel scrolling inside content work at ${width}px`, async ({page, guide}) => {
    await page.setViewportSize({width, height: 900});
    await guide.write();
    await expect(page.locator('.flow-api[data-repeatable="true"]')).toHaveCount(1);
    await expect(page.locator('.flow-edge-loop[data-to="A"]')).toHaveCount(1);
    await page.evaluate(() => scrollTo({top: document.documentElement.scrollHeight, behavior: 'instant'}));
    await expect(page.locator('header [data-action="annotations-copy"]')).toBeInViewport();
    expect((await page.locator('header').boundingBox()).y).toBeCloseTo(0, 0);
    await page.locator('.toc a').filter({hasText: '前置条件'}).first().evaluate(node => node.click());
    await expect.poll(async () => {
      const heading = await page.locator('h2').filter({hasText: '前置条件'}).first().boundingBox();
      const header = await page.locator('header').boundingBox();
      return heading.y >= header.y + header.height;
    }).toBe(true);
    await openApi(page);
    const pageTop = await page.evaluate(() => scrollY);
    await dialog(page).locator('.api-description details>summary').click();
    const body = page.locator('#dialog-body');
    const before = await body.evaluate(node => node.scrollTop);
    await wheelInside(page, body);
    await expect.poll(() => body.evaluate(node => node.scrollTop)).toBeGreaterThan(before);
    expect(await page.evaluate(() => scrollY)).toBe(pageTop);
    await dialog(page).getByRole('tab', {name: '请求体', exact: true}).click();
    await dialog(page).locator('[data-action="schema-open"]').first().click();
    await expect(dialog(page)).toHaveAttribute('data-view', 'schema');
    const schemaBefore = await body.evaluate(node => node.scrollTop);
    await wheelInside(page, body);
    await expect.poll(() => body.evaluate(node => node.scrollTop)).toBeGreaterThan(schemaBefore);
    expect(await page.evaluate(() => scrollY)).toBe(pageTop);
    await page.keyboard.press('Escape');
    await dialog(page).getByRole('button', {name: '示例 JSON', exact: true}).click();
    await expect(dialog(page).locator('.payload-example:visible pre')).toBeVisible();
    await dialog(page).getByRole('button', {name: '查看 JSON', exact: true}).click();
    await expect(dialog(page).getByRole('tab', {name: '原始 JSON', exact: true})).toHaveAttribute('aria-selected', 'true');
    await dialog(page).getByRole('tab', {name: '原始 JSON', exact: true}).click();
    const raw = dialog(page).locator('.raw-json');
    const rawBefore = await raw.evaluate(node => node.scrollTop);
    await wheelInside(page, raw);
    await expect.poll(() => raw.evaluate(node => node.scrollTop)).toBeGreaterThan(rawBefore);
    expect(await page.evaluate(() => scrollY)).toBe(pageTop);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test.describe('inside-modal touch scrolling', () => {
  test.use({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  test('touch gestures scroll the content but not the page behind it', async ({page, guide}) => {
    await guide.write();
    await openApi(page);
    await dialog(page).locator('.api-description details>summary').click();
    const before = await page.evaluate(() => scrollY);
    const body = page.locator('#dialog-body');
    const box = await body.boundingBox();
    const start = await body.evaluate(node => node.scrollTop);
    const client = await page.context().newCDPSession(page);
    const x = box.x + box.width / 2, y = box.y + box.height * .8;
    await client.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
    for (let i = 1; i <= 8; i++) {
      await client.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x, y: y - box.height * .55 * i / 8}]});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    }
    await client.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await expect.poll(() => body.evaluate(node => node.scrollTop)).toBeGreaterThan(start);
    expect(await page.evaluate(() => scrollY)).toBe(before);
    await client.detach();
  });
});
