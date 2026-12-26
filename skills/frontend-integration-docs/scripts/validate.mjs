#!/usr/bin/env node
import { parseArgs, loadDocument, printDiagnostics, printStats, reportFailure } from './lib/cli.mjs';

let args;
try {
  args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('用法: node scripts/validate.mjs input.md [--strict]\n校验失败时返回非零退出码；--strict 将警告视为错误。');
  } else {
    const model = await loadDocument(args.input, args.strict);
    printDiagnostics(model);
    if (!model.valid) { console.error('校验失败'); process.exitCode = 1; }
    else {
      console.log(`校验通过: ${args.input}`);
      printStats(model);
    }
  }
} catch (error) { reportFailure(error, { file: args?.input, stage: '文档校验' }); }
