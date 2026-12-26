#!/usr/bin/env node
import { mkdir, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { runtimeModule, parseArgs, loadDocument, printDiagnostics, printStats, reportFailure } from './lib/cli.mjs';

let temporary;
let args;
let stage = '参数解析';
try {
  args = parseArgs(process.argv.slice(2), { build: true });
  if (args.help) {
    console.log('用法: node scripts/build.mjs input.md [-o output.html] [--strict]\n一条命令完成校验与构建；默认输出同名 .html。失败不覆盖已有输出，无需浏览器或 Web Server。');
  } else {
    stage = '文档校验';
    const model = await loadDocument(args.input, args.strict);
    printDiagnostics(model);
    if (!model.valid) {
      console.error('校验失败：未生成 HTML');
      process.exitCode = 1;
    }
    else {
      stage = '渲染';
      const { renderDocument } = await runtimeModule('render.mjs');
      const html = await renderDocument(model);
      stage = '输出写入';
      await mkdir(path.dirname(path.resolve(args.output)), { recursive: true });
      temporary = `${args.output}.${randomUUID()}.tmp`;
      await writeFile(temporary, html, { encoding: 'utf8', flag: 'wx' });
      await rename(temporary, args.output);
      temporary = undefined;
      console.log(`输入文件: ${args.input}`);
      console.log(`输出文件: ${args.output}`);
      printStats(model);
      console.log(`HTML 文件大小: ${Buffer.byteLength(html, 'utf8')} bytes`);
      console.log('构建成功：脚本校验、渲染与文件写入已完成。');
    }
  }
} catch (error) { reportFailure(error, { file: args?.input, stage, code: stage === '渲染' ? 'RENDER_FAILURE' : stage === '输出写入' ? 'OUTPUT_WRITE_FAILURE' : 'BUILD_FAILURE' }); }
finally {
  if (temporary) {
    try { await unlink(temporary); }
    catch (error) { if (error.code !== 'ENOENT') reportFailure(error, { file: args?.input, stage: `临时文件清理（${temporary}）`, code: 'TEMP_CLEANUP_FAILURE' }); }
  }
}
