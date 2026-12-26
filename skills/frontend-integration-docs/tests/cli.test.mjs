import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, mkdir, copyFile, readdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { fixture } from './fixtures.mjs';

const root = new URL('../', import.meta.url);
function cli(script, args, env = {}) {
  return spawnSync(process.execPath, [`scripts/${script}.mjs`, ...args], { cwd: root, encoding: 'utf8', env: {...process.env, ...env} });
}

test('CLI validates and builds one self-contained HTML with complete stats', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-cli-'));
  try {
    const source = path.join(dir, 'input.md');
    const output = path.join(dir, 'nested', 'output.html');
    await writeFile(source, fixture());
    const build = cli('build', [source, '-o', output, '--strict']);
    assert.equal(build.status, 0, build.stderr);
    assert.match(build.stdout, /接口数量: 1/);
    assert.match(build.stdout, /流程节点数量: 3/);
    assert.match(build.stdout, /Schema 数量: 1/);
    assert.match(build.stdout, /HTML 文件大小: \d+ bytes/);
    const html = await readFile(output, 'utf8');
    assert.match(html, /<!doctype html>/i);
    assert.doesNotMatch(html, /<script\b[^>]*\bsrc\s*=/i);
    assert.doesNotMatch(html, /<link\b[^>]*\b(?:href|rel)\s*=/i);
    assert.doesNotMatch(html, /<iframe\b/i);
    assert.match(html, /Content-Security-Policy/i);
    const data = JSON.parse(html.match(/<script type="application\/json" id="document-data">([\s\S]*?)<\/script>/)[1]);
    assert.equal(data.annotations.document.sourcePath, source);
    assert.equal(data.source, fixture());
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('strict build completes without browser dependencies or a separate validation command', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-cli-no-browser-'));
  try {
    const source = path.join(dir, 'input.md');
    const output = path.join(dir, 'output.html');
    await writeFile(source, fixture());
    const build = cli('build', [source, '-o', output, '--strict'], {
      PLAYWRIGHT_BROWSERS_PATH: path.join(dir, 'no-browser-installed'),
      PLAYWRIGHT_CHANNEL: 'fid-browser-not-available',
    });
    assert.equal(build.status, 0, build.stderr);
    assert.equal(build.stderr, '');
    assert.match(build.stdout, /构建成功：脚本校验、渲染与文件写入已完成。/);
    assert.match(build.stdout, /已画入流程的接口: 1\/1/);
    assert.match(await readFile(output, 'utf8'), /<!doctype html>/i);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('strict build reports quality diagnostics directly and preserves the previous HTML on failure', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-cli-quality-'));
  try {
    const source = path.join(dir, 'quality.md');
    const output = path.join(dir, 'output.html');
    await writeFile(source, fixture().replace('      x-integration-status: reuse\n', '').replace('summary: 读取组件', 'summary: Read widget'));
    await writeFile(output, 'previous successful output');
    const build = cli('build', [source, '-o', output, '--strict']);
    assert.notEqual(build.status, 0);
    assert.match(build.stderr, /quality\.md:\d+:\d+: error \[API_STATUS_MISSING\]/);
    assert.match(build.stderr, /quality\.md:\d+:\d+: error \[API_LANGUAGE\]/);
    assert.match(build.stderr, /校验失败：未生成 HTML/);
    assert.doesNotMatch(build.stdout, /构建成功/);
    assert.equal(await readFile(output, 'utf8'), 'previous successful output');
    assert.deepEqual((await readdir(dir)).filter(file => file.endsWith('.tmp')), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('failed validation reports source location and preserves existing HTML', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-cli-'));
  try {
    const source = path.join(dir, 'bad.md');
    const output = path.join(dir, 'output.html');
    await writeFile(source, fixture({ flow: 'flowchart TD\nA["API: missingOperation"]' }));
    await writeFile(output, 'preserved');
    const result = cli('build', [source, '-o', output]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /bad\.md:\d+:\d+:/);
    assert.match(result.stderr, /missingOperation/);
    assert.match(result.stderr, /校验失败：未生成 HTML/);
    assert.equal(await readFile(output, 'utf8'), 'preserved');
    assert.deepEqual((await readdir(dir)).filter(file => file.endsWith('.tmp')), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('one build command rejects standalone endpoint headings with exact source line', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-cli-heading-'));
  try {
    const source = path.join(dir, 'input.md');
    const output = path.join(dir, 'output.html');
    const text = fixture().replace('## 接口说明', '## GET /api/widgets/{id}');
    await writeFile(source, text);
    await writeFile(output, 'preserved');
    const result = cli('build', [source, '-o', output]);
    assert.notEqual(result.status, 0);
    const line = text.split('\n').findIndex(value => value === '## GET /api/widgets/{id}') + 1;
    assert.ok(result.stderr.includes(`${source}:${line}:1: error [API_OPERATION_HEADING]`));
    assert.match(result.stderr, /将字段\/说明\/示例写入对应 OpenAPI/);
    assert.equal(await readFile(output, 'utf8'), 'preserved');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('missing input reports its input path and input-read phase', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-cli-missing-'));
  try {
    const source = path.join(dir, 'missing.md');
    for (const script of ['build', 'validate']) {
      const result = cli(script, [source]);
      assert.notEqual(result.status, 0);
      assert.ok(result.stderr.includes(`${source}:1:1:`));
      assert.match(result.stderr, /输入读取失败阶段/);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('renderer failures are located, preserve existing output and leave no temporary files', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-cli-render-'));
  try {
    const sandbox = path.join(dir, 'sandbox');
    await mkdir(path.join(sandbox, 'scripts', 'lib'), { recursive: true });
    await symlink(path.join(fileURLToPath(root), 'node_modules'), path.join(sandbox, 'node_modules'), 'junction');
    await copyFile(new URL('../scripts/build.mjs', import.meta.url), path.join(sandbox, 'scripts', 'build.mjs'));
    for (const file of ['cli.mjs', 'runtime.mjs', 'document.mjs', 'openapi.mjs', 'flow.mjs', 'flow-rules.mjs', 'lint.mjs', 'status-rules.mjs']) await copyFile(new URL(`../scripts/lib/${file}`, import.meta.url), path.join(sandbox, 'scripts', 'lib', file));
    await writeFile(path.join(sandbox, 'scripts', 'lib', 'render.mjs'), 'export async function renderDocument() { throw new Error("模拟渲染资源不可用"); }\n');
    const source = path.join(dir, 'input.md');
    const output = path.join(dir, 'output.html');
    await writeFile(source, fixture());
    await writeFile(output, 'preserved');
    const result = spawnSync(process.execPath, ['scripts/build.mjs', source, '-o', output], { cwd: sandbox, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.ok(result.stderr.includes(`${source}:1:1:`));
    assert.match(result.stderr, /渲染失败阶段：模拟渲染资源不可用/);
    assert.equal(await readFile(output, 'utf8'), 'preserved');
    assert.deepEqual((await readdir(dir)).filter(file => file.endsWith('.tmp')), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('output rename failures preserve the destination and remove their temporary HTML', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fid-cli-write-'));
  try {
    const source = path.join(dir, 'input.md');
    const output = path.join(dir, 'output.html');
    await writeFile(source, fixture());
    await mkdir(output);
    await writeFile(path.join(output, 'keep.txt'), 'preserved');
    const result = cli('build', [source, '-o', output]);
    assert.notEqual(result.status, 0);
    assert.ok(result.stderr.includes(`${source}:1:1:`));
    assert.match(result.stderr, /输出写入失败阶段/);
    assert.equal(await readFile(path.join(output, 'keep.txt'), 'utf8'), 'preserved');
    assert.deepEqual((await readdir(dir)).filter(file => file.endsWith('.tmp')), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('CLI help, unknown options, missing input and no source overwriting', async () => {
  assert.equal(cli('build', ['--help']).status, 0);
  assert.equal(cli('validate', ['--help']).status, 0);
  assert.notEqual(cli('validate', []).status, 0);
  assert.notEqual(cli('build', ['some.md', '--bogus']).status, 0);
  assert.notEqual(cli('build', ['some.md', '-o']).status, 0);
  assert.notEqual(cli('build', ['some.md', '-o', 'some.md']).status, 0);
  assert.notEqual(cli('build', ['some.md', '-o', 'output.js']).status, 0);
});
