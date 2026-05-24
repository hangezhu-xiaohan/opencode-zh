#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson } from '../lib/io.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const { values } = parseArgs({
  options: {
    binary: { type: 'string', default: `${process.env.HOME}/.local/bin/opencode-zh` },
    original: { type: 'string', default: `${process.env.HOME}/.local/bin/opencode` },
    translations: { type: 'string', default: `${ROOT}/catalog/zh-CN.json` },
  },
});

const checks = [];
let failed = 0;

function check(name, fn) {
  try {
    fn();
    checks.push({ name, status: 'PASS' });
  } catch (e) {
    checks.push({ name, status: 'FAIL', error: e.message });
    failed++;
  }
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf-8' });
  return { stdout: r.stdout || '', stderr: r.stderr || '', code: r.status };
}

const translations = await readJson(values.translations);
const translatedSamples = Object.values(translations.entries)
  .filter((t) => t.status === 'translated' && t.zh && t.zh.trim())
  .slice(0, 5);

if (translatedSamples.length === 0) {
  console.error('[verify] no translated entries to check; nothing meaningful to verify');
  process.exit(0);
}

check('--version exits 0 and has non-empty stdout', () => {
  const r = run(values.binary, ['--version']);
  if (r.code !== 0) throw new Error(`exit ${r.code}`);
  if (!r.stdout.trim()) throw new Error('empty stdout');
});

check('--help exits 0', () => {
  const r = run(values.binary, ['--help']);
  if (r.code !== 0) throw new Error(`exit ${r.code}`);
});

// opencode 在非 TTY 下把 --help 输出到 stderr，所以合并两个流
const helpRun = run(values.binary, ['--help']);
const helpOut = (helpRun.stdout || '') + (helpRun.stderr || '');

check('--help contains at least one translated Chinese phrase', () => {
  const hit = translatedSamples.some((t) => helpOut.includes(t.zh.trim().replace(/\s+$/, '')));
  if (!hit) throw new Error('no translated zh phrase found in --help');
});

check('--help does NOT contain the English original of any translated entry', () => {
  for (const t of translatedSamples) {
    if (helpOut.includes(t.en)) {
      throw new Error(`untranslated english still present: "${t.en}"`);
    }
  }
});

check('--help line count is within ±5% of original', () => {
  const origRun = run(values.original, ['--help']);
  const origHelp = (origRun.stdout || '') + (origRun.stderr || '');
  const origLines = origHelp.split('\n').length;
  const newLines = helpOut.split('\n').length;
  const ratio = Math.abs(newLines - origLines) / origLines;
  if (ratio > 0.05) {
    throw new Error(`line count delta ${(ratio * 100).toFixed(1)}% > 5%`);
  }
});

console.log('\n=== verify report ===');
for (const c of checks) {
  console.log(`  [${c.status}] ${c.name}${c.error ? ' — ' + c.error : ''}`);
}
console.log(`\n${checks.length - failed} / ${checks.length} passed`);

process.exit(failed > 0 ? 1 : 0);
