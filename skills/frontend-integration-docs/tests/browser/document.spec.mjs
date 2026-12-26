import { test, expect } from '@playwright/test';
import { readFile, mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseDocument } from '../../scripts/lib/document.mjs';
import { renderDocument } from '../../scripts/lib/render.mjs';
import { fixture } from '../fixtures.mjs';
import { contract } from '../fixtures.mjs';
import YAML from 'yaml';

const example = fileURLToPath(new URL('../../examples/provider-growth.html', import.meta.url));
const source = await readFile(new URL('../../examples/provider-growth.md', import.meta.url), 'utf8');

async function openExample(page) {
  const network = [], errors = [];
  page.on('request', request => { if (/^https?:/i.test(request.url())) network.push(request.url()); });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto(pathToFileURL(example).href);
  return { network, errors };
}

test('offline file:// renders custom shapes, no overlaps and no external requests', async ({ page }) => {
  const observed = await openExample(page);
  await expect(page.locator('blockquote .admonition-label').first()).toHaveText('注意');
  await expect(page.locator('.flow-svg')).toHaveCount(2);
  await expect(page.locator('[data-api-catalog]')).toHaveCount(1);
  await expect(page.locator('.api-card[open]')).toHaveCount(0);
  await expect(page.locator('.flow-node[data-node-type="api"]')).not.toHaveCount(0);
  await expect(page.locator('.flow-node[data-node-type="decision"] > polygon')).not.toHaveCount(0);
  await expect(page.locator('.flow-node[data-node-type="parallel"] > polygon')).toHaveCount(2);
  await expect(page.locator('.flow-node[data-node-type="terminal"] > circle')).toHaveCount(4);
  for (const status of ['reuse', 'new', 'changed', 'pending']) {
    await expect(page.locator(`.flow-node.flow-api.status-${status}`)).not.toHaveCount(0);
    await expect(page.locator(`.flow-node.flow-api.status-${status} .status-badge-label`)).not.toHaveCount(0);
  }
  await expect(page.locator('.flow-status-legend')).toHaveCount(2);
  await expect(page.locator('.api-summary .status-chip')).toHaveCount(4);
  expect(await page.locator('.flow-group .flow-edge').count()).toBe(0);
  expect(await page.locator('.flow-group [data-operation-id]').count()).toBe(0);
  const overlap = await page.locator('.flow-svg').evaluateAll(svgs => svgs.flatMap((svg, graph) => {
    const nodes = [...svg.querySelectorAll('[data-node-id]')].map(node => ({
      id: node.dataset.nodeId,
      x: +node.dataset.x, y: +node.dataset.y,
      width: +node.dataset.width, height: +node.dataset.height
    }));
    const collisions = [];
    nodes.forEach((a, i) => nodes.slice(i + 1).forEach(b => {
      if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) collisions.push(`${graph}:${a.id}/${b.id}`);
    }));
    return collisions;
  }));
  expect(overlap).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(observed.network).toEqual([]);
  expect(observed.errors).toEqual([]);
});

test('API diagram node opens a modal without scrolling, changing hash or expanding page cards', async ({ page }) => {
  await openExample(page);
  const node = page.locator('.flow-node[data-operation-id="updateGrowthStatus"]');
  const card = page.locator('.api-card[data-operation-id="updateGrowthStatus"]');
  await expect(card).not.toHaveAttribute('open', '');
  await node.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => ({ scroll: scrollY, hash: location.hash }));
  await node.click();
  const dialog = page.locator('#viewer-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('data-view', 'api');
  await expect(dialog).toHaveAttribute('data-operation-id', 'updateGrowthStatus');
  await expect(dialog).toContainText('operationId: updateGrowthStatus');
  await expect(card).not.toHaveAttribute('open', '');
  await expect(card).toHaveCount(1);
  expect(await page.evaluate(() => ({ scroll: scrollY, hash: location.hash }))).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(node).toBeFocused();
  await expect(card).not.toHaveAttribute('open', '');
  await node.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveAttribute('data-view', 'api');
  await expect(card).not.toHaveAttribute('open', '');
  await page.locator('[data-action="dialog-close"]').click();
  await expect(card.locator(':scope > .api-body')).toHaveCount(1);
});

test('API to Schema dialog returns to preserved interface tabs and focus with no duplicate IDs', async ({ page }) => {
  const observed = await openExample(page);
  const node = page.locator('.flow-node[data-operation-id="updateGrowthStatus"]');
  const card = page.locator('.api-card[data-operation-id="updateGrowthStatus"]');
  await node.click();
  const dialog = page.locator('#viewer-dialog');
  await dialog.getByRole('tab', { name: '请求体', exact: true }).click();
  const schema = dialog.locator('[data-action="schema-open"]').first();
  await schema.click();
  await expect(dialog).toHaveAttribute('data-view', 'schema');
  await expect(dialog.getByRole('button', { name: '返回接口', exact: true })).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索 Schema 字段' }).fill('status');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveAttribute('data-view', 'api');
  await expect(dialog.getByRole('tab', { name: '请求体', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(schema).toBeFocused();
  await schema.click();
  await page.locator('[data-action="dialog-back"]').click();
  await expect(dialog).toHaveAttribute('data-view', 'api');
  expect(await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(node => node.id);
    return ids.filter((id, i) => ids.indexOf(id) !== i);
  })).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(node).toBeFocused();
  await expect(card).not.toHaveAttribute('open', '');
  await expect(card.locator(':scope > .api-body')).toHaveCount(1);
  await card.locator('summary').first().click();
  await expect(card.getByRole('tab', { name: '请求体', exact: true })).toHaveAttribute('aria-selected', 'true');
  expect(observed.errors).toEqual([]);
  expect(observed.network).toEqual([]);
});

test('nested manual-copy fallback returns to Schema search and then its original API', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
    document.execCommand = () => false;
  });
  await openExample(page);
  await page.locator('.flow-node[data-operation-id="updateGrowthStatus"]').click();
  const dialog = page.locator('#viewer-dialog');
  await dialog.getByRole('tab', { name: '请求体', exact: true }).click();
  await dialog.locator('[data-action="schema-open"]').first().click();
  const search = dialog.getByRole('searchbox', { name: '搜索 Schema 字段' });
  await search.fill('status');
  await dialog.getByRole('button', { name: '复制 Schema', exact: true }).click();
  await expect(dialog).toHaveAttribute('data-view', 'manual-copy');
  const original = await page.getByRole('textbox', { name: '手动复制内容' }).inputValue();
  expect(() => JSON.parse(original)).not.toThrow();
  await page.locator('[data-action="dialog-back"]').click();
  await expect(dialog).toHaveAttribute('data-view', 'schema');
  await expect(search).toHaveValue('status');
  await page.locator('[data-action="dialog-back"]').click();
  await expect(dialog).toHaveAttribute('data-view', 'api');
  await expect(dialog.getByRole('tab', { name: '请求体', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.api-card[open]')).toHaveCount(0);
});

test('Schema dialog tree, search, raw JSON, copy and Escape focus restoration', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.copiedText = text; } } });
  });
  await openExample(page);
  const card = page.locator('.api-card[data-operation-id="updateGrowthStatus"]');
  await card.locator('summary').first().click();
  await card.getByRole('tab', { name: '请求体', exact: true }).click();
  const open = card.locator('[data-action="schema-open"]').first();
  await open.click();
  const dialog = page.locator('#viewer-dialog');
  await expect(dialog).toBeVisible();
  const search = dialog.getByRole('searchbox', { name: '搜索 Schema 字段' });
  await search.fill('status');
  await expect(dialog.locator('.schema-results')).toContainText('匹配');
  await dialog.getByRole('button', { name: '复制 Schema', exact: true }).click();
  const copied = await page.evaluate(() => window.copiedText);
  expect(() => JSON.parse(copied)).not.toThrow();
  await dialog.getByRole('tab', { name: '原始 JSON' }).click();
  await expect(dialog.locator('#schema-json-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(open).toBeFocused();
  await open.click();
  await dialog.locator('[data-action="dialog-close"]').click();
  await expect(dialog).not.toBeVisible();
});

test('original Markdown exact copy, source viewer search, select all and clipboard fallback', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.copiedText = text; } } });
  });
  await openExample(page);
  await page.locator('header [data-action="source-copy"]').click();
  expect(await page.evaluate(() => window.copiedText)).toBe(source);
  await page.locator('[data-action="source-view"]').click();
  const area = page.locator('#markdown-source');
  await expect(area).toHaveValue(source);
  const search = page.getByRole('searchbox', { name: '搜索 Markdown 原稿' });
  await search.pressSequentially('operationId');
  await expect(search).toHaveValue('operationId');
  await expect(search).toBeFocused();
  await page.locator('[data-action="source-select-all"]').click();
  expect(await area.evaluate(node => node.selectionEnd - node.selectionStart)).toBe(source.length);
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied'); } } });
    document.execCommand = command => { if (command === 'copy') { window.copiedText = document.activeElement.value; return true; } return false; };
  });
  await page.locator('header [data-action="source-copy"]').click();
  expect(await page.evaluate(() => window.copiedText)).toBe(source);
  await page.evaluate(() => { document.execCommand = () => false; });
  await page.locator('header [data-action="source-copy"]').click();
  await expect(page.locator('#viewer-dialog')).toBeVisible();
  await expect(page.getByRole('textbox', { name: '手动复制内容' })).toHaveValue(source);
});

test('theme, TOC, zoom, fit, fullscreen and mobile layout', async ({ page }) => {
  const observed = await openExample(page);
  const beforeTheme = await page.locator('html').getAttribute('data-theme');
  await page.getByLabel('主题模式').selectOption(beforeTheme === 'dark' ? 'light' : 'dark');
  expect(await page.locator('html').getAttribute('data-theme')).not.toBe(beforeTheme);
  const svg = page.locator('.flow-svg').first();
  const beforeWidth = await svg.getAttribute('width');
  await page.locator('[data-action="zoom-in"]').first().click();
  expect(Number(await svg.getAttribute('width'))).toBeGreaterThan(Number(beforeWidth));
  await page.locator('[data-action="zoom-out"]').first().click();
  await page.locator('[data-action="flow-fit"]').first().click();
  await page.locator('[data-action="flow-fullscreen"]').first().click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement || !!document.querySelector('.flow-panel.is-fullscreen'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement || !!document.querySelector('.flow-panel.is-fullscreen'))).toBe(false);
  const tocLink = page.locator('.toc a').filter({ hasText: '验收标准' }).first();
  await tocLink.click();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toContain('验收标准');
  await expect(tocLink).toHaveClass(/active/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-action="toc-toggle"]').click();
  await expect(tocLink).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(observed.errors).toEqual([]);
});

test('system theme applies before body paint and tracks OS changes without an author choice', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    window.firstBodyTheme = null;
    const observer = new MutationObserver(() => {
      if (document.body && window.firstBodyTheme === null) {
        window.firstBodyTheme = document.documentElement.dataset.theme;
        observer.disconnect();
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  const observed = await openExample(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByLabel('主题模式')).toHaveValue('system');
  expect(await page.evaluate(() => window.firstBodyTheme)).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(observed.errors).toEqual([]);
  expect(observed.network).toEqual([]);
});

test('manual theme overrides are explicit and returning to system restores live following', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openExample(page);
  await page.getByLabel('主题模式').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.getByLabel('主题模式')).toHaveValue('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByLabel('主题模式').selectOption('system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.getByLabel('主题模式')).toHaveValue('system');
});

test('blocked preference storage still follows the OS and permits a temporary manual selection', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('storage unavailable'); } });
  });
  const observed = await openExample(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByLabel('主题模式').selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByLabel('主题模式').selectOption('system');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(observed.errors).toEqual([]);
});

test('malicious Markdown and contract descriptions never execute or load resources', async ({ page }) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-security-'));
  try {
    const attack = '<script>window.fidPwned=1</script><img src="https://example.invalid/attack" onerror="window.fidPwned=2">';
    const md = fixture({ prose: `${attack}\n\n![remote](https://example.invalid/pixel.png)\n\n[unsafe](javascript:alert(1))\n\n\`\`\`text\n</script><script>window.fidPwned=3</script>\n\`\`\`` });
    const model = parseDocument(md);
    expect(model.valid).toBe(true);
    const file = path.join(dir, 'attack.html');
    await writeFile(file, await renderDocument(model));
    const requests = [], errors = [];
    page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(file).href);
    expect(await page.evaluate(() => window.fidPwned)).toBeUndefined();
    expect(await page.locator('img').count()).toBe(0);
    expect(requests).toEqual([]);
    expect(errors).toEqual([]);
    await page.locator('[data-action="source-view"]').click();
    await expect(page.locator('#markdown-source')).toHaveValue(md);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('long prose and code stay complete in dialogs', async ({ page }) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-density-'));
  try {
    const fence = '`'.repeat(3);
    const longCode = Array.from({ length: 45 }, (_, i) => `long line ${i}`).join('\n');
    const md = fixture({ prose: '业务说明。'.repeat(250) }) + '\n' + fence + 'text\n' + longCode + '\n' + fence + '\n';
    const model = parseDocument(md);
    expect(model.valid, JSON.stringify(model.diagnostics)).toBe(true);
    const file = path.join(dir, 'density.html');
    await writeFile(file, await renderDocument(model));
    await page.goto(pathToFileURL(file).href);
    for (const selector of ['.code-block[data-display="modal"]', '.prose-modal[data-display="modal"]']) {
      const button = page.locator(`${selector} [data-action="content-open"]`).first();
      const id = Number(await button.getAttribute('data-content-id'));
      const original = await page.locator('#document-data').evaluate((node, index) => JSON.parse(node.textContent).contents[index].content, id);
      await button.click();
      await expect(page.locator('#dialog-body pre code')).toHaveText(original);
      await page.locator('[data-action="dialog-close"]').click();
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('visual acceptance screenshots for the example page', async ({ page }) => {
  await openExample(page);
  const directory = fileURLToPath(new URL('../../verification/screenshots/', import.meta.url));
  await mkdir(directory, { recursive: true });
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: path.join(directory, 'desktop-light.png') });
  await page.locator('[data-action="flow-fit"]').first().click();
  await page.locator('.flow-panel').first().screenshot({ path: path.join(directory, 'flow-light.png') });
  await page.getByLabel('主题模式').selectOption('dark');
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: path.join(directory, 'desktop-dark.png') });
  const card = page.locator('.api-card[data-operation-id="updateGrowthStatus"]');
  await card.locator('summary').first().click();
  await card.getByRole('tab', { name: '请求体', exact: true }).click();
  await card.locator('[data-action="schema-open"]').first().click();
  await page.screenshot({ path: path.join(directory, 'schema-dialog.png') });
  await page.keyboard.press('Escape');
  await page.getByLabel('主题模式').selectOption('system');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.screenshot({ path: path.join(directory, 'mobile-light.png') });
});

test('long flow labels fit custom shapes when legacy TD and LR both render horizontally', async ({ page }) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-long-flow-'));
  try {
    const graph = `flowchart LR
S(("开始并检查完整业务上下文的长标签"))
D{"当前登录权限与资源版本是否都满足提交要求？"}
A["API: getWidget"]
B["更新页面并向用户展示服务端返回的完整处理结果和后续操作提示"]
E["ERROR: 当前权限或资源状态不满足条件，需要保留草稿并重新加载详情"]
F(("本轮业务处理已经结束请查看完整结果"))
subgraph G["并行业务处理 · 无先后顺序"]
P{{"计算当前用户可见的完整业务配置与本地展示提示信息"}}
Q{{"检查所有其他业务条件并生成同级业务事项集合"}}
end
S --> D
D -->|通过| G
D -->|拒绝| E
G --> A
A --> B
B --> F
E --> F`;
    let md = fixture({ flow: graph });
    md = md.replace('summary: 读取组件', 'summary: 读取用于完整联调验证的组件业务数据及其当前状态信息');
    md += '\n## 旧文档方向兼容\n```mermaid\n' + graph.replace('flowchart LR', 'flowchart TD') + '\n```\n';
    const model = parseDocument(md);
    expect(model.valid, JSON.stringify(model.diagnostics)).toBe(true);
    const file = path.join(dir, 'long-labels.html');
    await writeFile(file, await renderDocument(model));
    await page.goto(pathToFileURL(file).href);
    await expect(page.locator('.flow-svg[data-direction="LR"]')).toHaveCount(2);
    const overflow = await page.locator('.flow-svg').evaluateAll(svgs => {
      const failures = [];
      for (const [graph, svg] of svgs.entries()) {
        for (const node of svg.querySelectorAll('.flow-node')) {
          const x = +node.dataset.x, y = +node.dataset.y, width = +node.dataset.width, height = +node.dataset.height;
          const type = node.dataset.nodeType;
          for (const text of node.querySelectorAll('tspan')) {
            const box = text.getBBox();
            const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]];
            const fits = corners.every(([px, py]) => {
              if (type === 'terminal') return Math.hypot(px - (x + width / 2), py - (y + height / 2)) <= width / 2 + 1;
              if (type === 'decision') return Math.abs(px - (x + width / 2)) / (width / 2) + Math.abs(py - (y + height / 2)) / (height / 2) <= 1.02;
              const inset = type === 'parallel' ? 20 * Math.abs(py - (y + height / 2)) / (height / 2) : 0;
              return px >= x + inset - 1 && px <= x + width - inset + 1 && py >= y - 1 && py <= y + height + 1;
            });
            if (!fits) failures.push(`${graph}:${node.dataset.nodeId}:${text.textContent}`);
          }
        }
      }
      return failures;
    });
    expect(overflow).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('Schema alias chains preserve fields, own special names, parameter content and auth schemes', async ({ page }) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-schema-chain-'));
  try {
    const spec = YAML.parse(contract);
    spec.components.schemas.Widget = { $ref: '#/components/schemas/WidgetAlias' };
    spec.components.schemas.WidgetAlias = { $ref: '#/components/schemas/prototype' };
    spec.components.schemas.prototype = {
      type: 'object', required: ['constructor'], properties: {
        constructor: { type: 'string', description: '合法业务字段名' },
        ['__proto__']: { type: 'integer' },
        status: { type: 'string', enum: ['available'] }
      }
    };
    spec.paths['/api/widgets/{id}'].get.parameters = [{
      name: 'filter', in: 'query', content: { 'application/json': {
        schema: { type: 'object', properties: { active: { type: 'boolean' } } }, example: { active: true }
      } }
    }];
    spec.security = [{ fixtureAuth: [] }];
    spec.components.securitySchemes = { fixtureAuth: { type: 'apiKey', in: 'header', name: 'X-Api-Key', description: '测试契约的请求头' } };
    const model = parseDocument(fixture({ api: JSON.stringify(spec) + '\n' }), { strict: true });
    expect(model.valid, JSON.stringify(model.diagnostics)).toBe(true);
    const file = path.join(dir, 'schema-chain.html');
    await writeFile(file, await renderDocument(model));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(pathToFileURL(file).href);
    const card = page.locator('.api-card').first();
    await card.locator('summary').first().click();
    await expect(card.locator('.api-summary .auth-chip')).toHaveText('需要认证');
    const auth = card.locator('.auth-info');
    await expect(auth).not.toHaveAttribute('open', '');
    await auth.locator(':scope > summary').click();
    await expect(auth).toContainText('X-Api-Key');
    const parameters = card.locator('[role="tabpanel"]:visible');
    await expect(parameters).not.toContainText('X-Api-Key');
    await expect(parameters).toContainText('filter');
    await expect(parameters.locator('.schema-key').filter({ hasText: /^active$/ })).toHaveCount(1);
    await card.getByRole('tab', { name: '响应', exact: true }).click();
    const response = card.locator('[role="tabpanel"]:visible');
    await expect(response.locator('.schema-key').filter({ hasText: /^constructor$/ })).toHaveCount(1);
    await expect(response.locator('.schema-key').filter({ hasText: /^__proto__$/ })).toHaveCount(1);
    await expect(response).toContainText('合法业务字段名');
    await response.locator('[data-action="schema-open"]').first().click();
    await page.getByRole('searchbox', { name: '搜索 Schema 字段' }).fill('constructor');
    await expect(page.locator('.schema-match').first()).toContainText('constructor');
    expect(await page.evaluate(() => ({}).pollutedByIntegrationDocs)).toBeUndefined();
    expect(errors).toEqual([]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('independently authored inventory guide builds and runs offline from raw fixture evidence', async ({ page }) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-forward-browser-'));
  try {
    const input = await readFile(new URL('../fixtures/inventory-integration.md', import.meta.url), 'utf8');
    const model = parseDocument(input, { strict: true });
    expect(model.valid, JSON.stringify(model.diagnostics)).toBe(true);
    expect(model.apis.map(api => api.operationId)).toEqual(['getInventory', 'reserveInventory']);
    const file = path.join(dir, 'inventory.html');
    await writeFile(file, await renderDocument(model));
    const errors = [], requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
    await page.goto(pathToFileURL(file).href);
    await page.locator('.flow-node[data-operation-id="reserveInventory"]').click();
    const api = page.locator('#viewer-dialog[data-view="api"]');
    await expect(api).toBeVisible();
    await api.getByRole('tab', { name: '请求体', exact: true }).click();
    await expect(api.locator('[role="tabpanel"]:visible')).toContainText('quantity');
    await page.keyboard.press('Escape');
    await page.locator('[data-action="source-view"]').click();
    await expect(page.locator('#markdown-source')).toHaveValue(input);
    expect(errors).toEqual([]);
    expect(requests).toEqual([]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('status legend and API actions stay centered as summaries wrap and open', async ({page}) => {
  await openExample(page);
  const entry = page.locator('.api-entry').first();
  const summary = entry.locator('.api-summary');
  const arrow = summary.locator('.api-chevron');
  for (const width of [1080, 390]) {
    await page.setViewportSize({width, height: 850});
    const icons = await page.locator('.flow-status-legend .legend-status').evaluateAll(items => items.map(item => {
      const icon = getComputedStyle(item, '::before');
      return [getComputedStyle(item).alignItems, icon.boxSizing, icon.width, icon.height];
    }));
    expect(icons.length).toBeGreaterThan(0);
    for (const icon of icons) expect(icon).toEqual(['center', 'border-box', '20px', '14px']);
    if (width === 390) await summary.locator('strong').evaluate(node => { node.textContent = '验证多行接口名称'.repeat(5); });
    for (const open of [false, true]) {
      await expect(arrow).toBeVisible();
      const layout = await entry.evaluate(row => {
        const center = selector => {
          const box = row.querySelector(selector).getBoundingClientRect();
          return box.top + box.height / 2;
        };
        const path = row.querySelector('.api-chevron path');
        const point = ratio => path.getPointAtLength(path.getTotalLength()*ratio).matrixTransform(path.getScreenCTM());
        const start = point(0), tip = point(.5), end = point(1);
        return {
          offsets: ['.api-chevron', '.annotation-button'].map(selector=>center(selector)-center('.api-summary')),
          direction: [tip.x-(start.x+end.x)/2, tip.y-(start.y+end.y)/2].map(value=>Math.round(value))
        };
      });
      for (const offset of layout.offsets) expect(Math.abs(offset)).toBeLessThan(1);
      expect(layout.direction).toEqual(open ? [0,6] : [6,0]);
      await summary.click();
    }
  }
});
