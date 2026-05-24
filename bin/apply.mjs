#!/usr/bin/env node
import { readFile, writeFile, chmod, rename } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import { readJson, writeJson, sha256OfFile } from '../lib/io.mjs';
import { preparePatch, applyPatches } from '../lib/patch.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const { values } = parseArgs({
  options: {
    binary: { type: 'string', default: `${process.env.HOME}/.local/bin/opencode` },
    catalog: { type: 'string', default: `${ROOT}/catalog/strings.json` },
    translations: { type: 'string', default: `${ROOT}/catalog/zh-CN.json` },
    output: { type: 'string', default: `${process.env.HOME}/.local/bin/opencode-zh` },
    'dry-run': { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
  },
});

const binaryPath = resolve(values.binary);
const catalogPath = resolve(values.catalog);
const translationsPath = resolve(values.translations);
const outputPath = resolve(values.output);

console.error(`[apply] binary: ${binaryPath}`);
console.error(`[apply] catalog: ${catalogPath}`);
console.error(`[apply] translations: ${translationsPath}`);
console.error(`[apply] output: ${outputPath}`);

const catalog = await readJson(catalogPath);
const translations = await readJson(translationsPath);

// 校验 SHA256
const sha = await sha256OfFile(binaryPath);
if (catalog._meta.binary_sha256 !== sha) {
  const msg = `binary sha256 mismatch: catalog=${catalog._meta.binary_sha256}, actual=${sha}`;
  if (values.force) {
    console.error(`[apply] WARNING: ${msg} (forced)`);
  } else {
    console.error(`[apply] ERROR: ${msg}`);
    console.error(`[apply] run extract.mjs to regenerate catalog, or use --force`);
    process.exit(2);
  }
}

const buf = await readFile(binaryPath);
const patches = [];
const overflow = [];
const stats = { ok: 0, skip: 0, overflow: 0, missing_entry: 0 };

for (const [id, t] of Object.entries(translations.entries)) {
  const entry = catalog.entries[id];
  if (!entry) {
    stats.missing_entry++;
    console.error(`[apply] WARN id not in catalog: ${id}`);
    continue;
  }
  if (entry.en !== t.en) {
    console.error(`[apply] WARN en mismatch for ${id}: catalog="${entry.en}" translation="${t.en}"`);
  }
  const nextByte = entry.next_byte === null ? undefined : parseInt(entry.next_byte, 16);
  const r = preparePatch({ en: entry.en, zh: t.zh, nextByte });
  if (r.status === 'skip') { stats.skip++; continue; }
  if (r.status === 'overflow') {
    stats.overflow++;
    overflow.push({ id, en: entry.en, zh: t.zh, en_bytes: r.enBytes, zh_bytes: r.zhBytes });
    continue;
  }
  // 应用到所有 offset
  for (const offset of entry.offsets) {
    patches.push({ offset, bytes: r.bytes });
  }
  stats.ok++;
}

// 按 offset 降序排
patches.sort((a, b) => b.offset - a.offset);

console.error(`[apply] stats:`, stats);

if (overflow.length > 0) {
  const overflowPath = `${ROOT}/catalog/overflow.json`;
  await writeJson(overflowPath, { generated_at: new Date().toISOString(), entries: overflow });
  console.error(`[apply] ${overflow.length} overflow entries written to ${overflowPath}`);
}

if (values['dry-run']) {
  console.error(`[apply] dry-run: would write ${patches.length} patches`);
  process.exit(0);
}

const patched = applyPatches(buf, patches);
if (patched.length !== buf.length) {
  console.error(`[apply] FATAL: output size changed (${buf.length} -> ${patched.length})`);
  process.exit(3);
}

const tmpPath = `${outputPath}.tmp.${process.pid}`;
await writeFile(tmpPath, patched);
await chmod(tmpPath, 0o755);
await rename(tmpPath, outputPath);
console.error(`[apply] wrote ${outputPath} (${patched.length} bytes, ${patches.length} patches)`);
