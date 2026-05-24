#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractAsciiStrings, findSeedOffsets, extractQuotedFromRun } from '../lib/scan.mjs';
import { classify, loadFilters } from '../lib/classify.mjs';
import { writeJson, sha256OfFile } from '../lib/io.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const { values } = parseArgs({
  options: {
    binary: { type: 'string', default: `${process.env.HOME}/.local/bin/opencode` },
    output: { type: 'string', default: `${ROOT}/catalog/strings.json` },
    'min-len': { type: 'string', default: '8' },
    'include-tier3': { type: 'boolean', default: false },
    'opencode-version': { type: 'string' },
    'large-run-threshold': { type: 'string', default: '2000' },
  },
});

const binaryPath = resolve(values.binary);
const outputPath = resolve(values.output);
const minLen = parseInt(values['min-len'], 10);
const includeTier3 = values['include-tier3'];
const largeRunThreshold = parseInt(values['large-run-threshold'], 10);

// 用于在大 run 内挖嵌入字面量的正则模式
const QUOTED_PATTERNS = [
  { name: 'yargs.describe', regex: /describe:"([^"\\]{8,300})"/g },
  { name: 'yargs.description', regex: /description:"([^"\\]{8,300})"/g },
  { name: 'tool.description', regex: /"description":"([^"\\]{8,400})"/g },
  { name: 'system_prompt', regex: /"(You are [^"\\]{20,5000})"/g },
];

console.error(`[extract] reading ${binaryPath}`);
const buf = await readFile(binaryPath);
const sha = await sha256OfFile(binaryPath);
console.error(`[extract] sha256 = ${sha}`);
console.error(`[extract] size  = ${buf.length} bytes`);

const filters = await loadFilters(`${ROOT}/filters`);
console.error(`[extract] loaded ${filters.seeds.length} seeds, ${filters.blocklist.length} blocklist rules`);

// === 路径 A：seeds 驱动直接定位 ===
const seedHits = findSeedOffsets(buf, filters.seeds);
console.error(`[extract] seeds path: ${seedHits.length} occurrences`);

// === 路径 B：扫描独立 ASCII run ===
const runs = extractAsciiStrings(buf, minLen);
console.error(`[extract] run path: ${runs.length} ASCII runs`);

// === 路径 C：在大 run 内部用正则挖嵌入字面量 ===
const quoted = [];
for (const r of runs) {
  if (r.text.length < largeRunThreshold) continue;
  const found = extractQuotedFromRun(buf, r.offset, r.text, QUOTED_PATTERNS);
  quoted.push(...found);
}
console.error(`[extract] quoted path: ${quoted.length} embedded literals from large runs`);

// === 合并所有候选 ===
// 优先级：seedHits > quoted > runs（小 run）
// 同 text 聚合 offsets
const byText = new Map();

function addCandidate(text, offset, nextByte, source) {
  if (!byText.has(text)) {
    byText.set(text, { text, offsets: [], nextByte, source });
  }
  const entry = byText.get(text);
  if (!entry.offsets.includes(offset)) {
    entry.offsets.push(offset);
  }
  // 若已有更高优先级的 source 就不覆盖
}

for (const h of seedHits) addCandidate(h.text, h.offset, h.nextByte, 'seed');
for (const h of quoted) addCandidate(h.text, h.offset, h.nextByte, h.source);
for (const r of runs) {
  // 大 run 本身不直接加入候选（它包含的有意义子串已被 quoted 抓走）
  if (r.text.length >= largeRunThreshold) continue;
  addCandidate(r.text, r.offset, r.nextByte, 'run');
}

console.error(`[extract] merged candidates: ${byText.size}`);

const entries = {};
const stats = { tier1: 0, tier2: 0, tier3: 0, blocked: 0, dup: 0 };

for (const { text, offsets, nextByte, source } of byText.values()) {
  const c = classify(text, filters);
  if (!c.included) { stats.blocked++; continue; }
  if (c.tier === 3 && !includeTier3) { stats.tier3++; continue; }

  // id：category + 内容前 30 字符的 slug
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30).replace(/^_+|_+$/g, '');
  const id = `${c.category}.${slug}`;

  if (entries[id]) {
    let i = 2;
    while (entries[`${id}_${i}`]) i++;
    entries[`${id}_${i}`] = build(text, offsets, nextByte, c, source);
    stats.dup++;
  } else {
    entries[id] = build(text, offsets, nextByte, c, source);
  }
  stats[`tier${c.tier}`]++;
}

function build(text, offsets, nextByte, c, source) {
  return {
    en: text,
    offsets: offsets.sort((a, b) => a - b),
    max_bytes: Buffer.byteLength(text, 'utf-8'),
    tier: c.tier,
    category: c.category,
    next_byte: nextByte === undefined ? null : `0x${nextByte.toString(16).padStart(2, '0')}`,
    source,
  };
}

const out = {
  _meta: {
    opencode_version: values['opencode-version'] ?? (await readVersion()),
    binary_sha256: sha,
    binary_size: buf.length,
    generated_at: new Date().toISOString(),
    stats,
    sources: {
      seeds: seedHits.length,
      quoted: quoted.length,
      runs: runs.length,
    },
  },
  entries,
};

await writeJson(outputPath, out);
console.error(`[extract] wrote ${Object.keys(entries).length} entries to ${outputPath}`);
console.error(`[extract] stats:`, stats);

async function readVersion() {
  try {
    const v = await readFile(`${ROOT}/.opencode-version`, 'utf-8');
    return v.trim();
  } catch {
    return 'unknown';
  }
}
