import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

function dependenciesPresent(directory) {
  return ['markdown-it', 'yaml', 'highlight.js', '@dagrejs/dagre'].every(name =>
    existsSync(path.join(directory, 'node_modules', name, 'package.json')));
}

// skills check hashes the whole installed folder. Keep npm's writes outside it.
// Snapshot only the renderer and its locked dependencies, never the caller's files.
export async function runtimeLibrary() {
  if (dependenciesPresent(root)) return new URL('./', import.meta.url);
  const files = new Map();
  const digest = createHash('sha256').update(JSON.stringify([process.platform, process.arch, process.versions.node]));
  async function collect(relative) {
    const entries = await readdir(path.join(root, relative), { withFileTypes: true });
    for (const entry of entries.sort((a,b) => a.name.localeCompare(b.name, 'en'))) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const name = path.join(relative, entry.name);
      if (entry.isDirectory()) await collect(name);
      else if (entry.isFile() && /\.(mjs|js|css)$/.test(name)) files.set(name, await readFile(path.join(root, name)));
    }
  }
  for (const name of ['package.json', 'package-lock.json']) files.set(name, await readFile(path.join(root, name)));
  await collect('scripts/lib');
  await collect('assets/renderer');
  for (const [name, data] of files) digest.update(JSON.stringify([name, data.length])).update(data);

  const configured = process.env.XDG_CACHE_HOME;
  const cache = configured && path.isAbsolute(configured) ? configured : path.join(homedir(), '.cache');
  const base = path.join(cache, 'frontend-integration-docs');
  const target = path.join(base, digest.digest('hex'));
  const library = pathToFileURL(path.join(target, 'scripts', 'lib') + path.sep);
  if (existsSync(target)) {
    if (!dependenciesPresent(target) || [...files.keys()].some(name => !existsSync(path.join(target, name)))) {
      throw new Error(`运行缓存不完整，请移走该目录后重试：${target}`);
    }
    return library;
  }
  await mkdir(base, { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(path.join(base, 'setup-'));
  try {
    for (const [name, data] of files) {
      const file = path.join(temp, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, data);
    }
    const args = ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'];
    const options = { cwd: temp, stdio: ['ignore', 'ignore', 'inherit'] };
    if (process.platform === 'win32') execFileSync('cmd.exe', ['/d', '/c', 'npm', ...args], options);
    else execFileSync('npm', args, options);
    // Concurrent first builds may prepare the same immutable version.
    try { await rename(temp, target); }
    catch (error) { if (!['ENOTEMPTY', 'EEXIST', 'EPERM'].includes(error.code) || !existsSync(target)) throw error; }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  return library;
}
