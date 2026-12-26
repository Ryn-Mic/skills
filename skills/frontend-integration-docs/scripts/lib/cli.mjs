import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { runtimeLibrary } from './runtime.mjs';

let library;
export async function runtimeModule(name) {
  library ??= runtimeLibrary();
  return import(new URL(name, await library));
}

export function parseArgs(args, { build = false } = {}) {
  let input;
  let output;
  let strict = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') return { help: true };
    if (arg === '--strict') { strict = true; continue; }
    if (build && (arg === '-o' || arg === '--output')) {
      if (!args[i + 1] || args[i + 1].startsWith('-')) throw new Error(`${arg} 需要输出文件路径`);
      output = args[++i];
      continue;
    }
    if (arg.startsWith('-')) throw new Error(`未知参数：${arg}`);
    if (input) throw new Error('仅支持一个 Markdown 输入文件');
    input = arg;
  }
  if (!input) throw new Error('缺少 Markdown 输入文件；使用 --help 查看用法');
  if (build) {
    output ??= input.replace(/\.[^.\/\\]+$/, '') + '.html';
    if (path.resolve(input) === path.resolve(output)) throw new Error('输出文件不能覆盖 Markdown 原稿');
    if (path.extname(output).toLowerCase() !== '.html') throw new Error('输出文件必须使用 .html 扩展名');
  }
  return { input, output, strict };
}

export function printDiagnostics(model) {
  for (const d of model.diagnostics) {
    const severity = d.severity === 'error' ? 'error' : 'warning';
    console.error(`${d.file}:${d.line}:${d.column || 1}: ${severity} [${d.code}] ${d.message}`);
  }
}

export async function loadDocument(input, strict) {
  let source;
  try { source = await readFile(input, 'utf8'); }
  catch (error) { throw Object.assign(new Error(error.message, { cause: error }), { file: input, stage: '输入读取', code: 'INPUT_READ_FAILURE' }); }
  try {
    const { parseDocument } = await runtimeModule('document.mjs');
    const model = parseDocument(source, { file: input, strict });
    model.sourcePath = path.resolve(input);
    if (!model.valid) return model;
    const { applyIntegrationLint } = await runtimeModule('lint.mjs');
    return applyIntegrationLint(model, { file: input, strict });
  } catch (error) { throw Object.assign(new Error(error.message, { cause: error }), { file: input, stage: '文档解析', code: 'DOCUMENT_PARSE_FAILURE' }); }
}

export function printStats(model) {
  console.log(`接口数量: ${model.stats.apis}`);
  console.log(`流程节点数量: ${model.stats.nodes}`);
  console.log(`Schema 数量: ${model.stats.schemas}`);
  console.log(`校验警告数量: ${model.stats.warnings}`);
  const integration = model.stats.integration;
  if (integration) {
    console.log(`已画入流程的接口: ${integration.inFlow}/${integration.apis}（显式豁免 ${integration.exempt}，未覆盖 ${integration.uncovered}）`);
    console.log(`联调状态: 复用 ${integration.status.reuse} · 新增 ${integration.status.new} · 改造 ${integration.status.changed} · 待确认 ${integration.status.pending} · 未标注 ${integration.status.unset}`);
    console.log(`说明缺少中文的条目: ${integration.languageIssues}`);
  }
}

export function reportFailure(error, { file, stage = '参数解析', code = 'CLI_FAILURE' } = {}) {
  const location = error.file || file || '<命令行>';
  console.error(`${location}:1:1: error [${error.code || code}] ${error.stage || stage}失败阶段：${error.message || String(error)}`);
  process.exitCode = 1;
}
