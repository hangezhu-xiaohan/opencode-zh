#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, writeJson } from '../lib/io.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

const { values, positionals } = parseArgs({
  options: {
    'merge-translations': { type: 'string' },
    'output-catalog': { type: 'string' },
  },
  allowPositionals: true,
});

if (positionals.length < 2) {
  console.error('usage: diff-versions.mjs <old-strings.json> <new-strings.json> [--merge-translations <path>] [--output-catalog <path>]');
  process.exit(2);
}

const oldPath = resolve(positionals[0]);
const newPath = resolve(positionals[1]);
const oldCat = await readJson(oldPath);
const newCat = await readJson(newPath);

// 按 en 文本反向索引旧 catalog
const oldByEn = new Map();
for (const [id, e] of Object.entries(oldCat.entries)) {
  oldByEn.set(e.en, { id, entry: e });
}

// 简单的字符串相似度（Jaccard on 3-gram）—— 用于检测 modified
function trigrams(s) {
  const set = new Set();
  for (let i = 0; i <= s.length - 3; i++) set.add(s.slice(i, i + 3));
  return set;
}
function similarity(a, b) {
  const A = trigrams(a), B = trigrams(b);
  if (A.size === 0 && B.size === 0) return 1;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

const unchanged = [];
const modified = [];
const created = [];

// 收集新 catalog 里没在旧 catalog 中精确匹配 en 的条目，作为 modified/created 候选
const unmatchedNew = [];
for (const [newId, e] of Object.entries(newCat.entries)) {
  const old = oldByEn.get(e.en);
  if (old) {
    unchanged.push({ oldId: old.id, newId, en: e.en });
  } else {
    unmatchedNew.push({ newId, entry: e });
  }
}

// 对每个 unmatched 新条目，找最相似的旧 en
const usedOldIds = new Set(unchanged.map((u) => u.oldId));
for (const { newId, entry: ne } of unmatchedNew) {
  let bestSim = 0;
  let bestOld = null;
  for (const [oldId, oe] of Object.entries(oldCat.entries)) {
    if (usedOldIds.has(oldId)) continue;
    // 同 category 才比，减少误匹配
    if (oe.category !== ne.category) continue;
    const sim = similarity(oe.en, ne.en);
    if (sim > bestSim) {
      bestSim = sim;
      bestOld = { oldId, oldEn: oe.en };
    }
  }
  if (bestSim >= 0.45 && bestOld) {
    modified.push({ oldId: bestOld.oldId, newId, oldEn: bestOld.oldEn, newEn: ne.en, similarity: bestSim });
    usedOldIds.add(bestOld.oldId);
  } else {
    created.push({ id: newId, en: ne.en });
  }
}

const removed = [];
for (const [oldId, e] of Object.entries(oldCat.entries)) {
  if (!usedOldIds.has(oldId)) {
    removed.push({ id: oldId, en: e.en });
  }
}

console.error(`[diff] unchanged: ${unchanged.length}`);
console.error(`[diff] modified : ${modified.length}`);
console.error(`[diff] created  : ${created.length}`);
console.error(`[diff] removed  : ${removed.length}`);

if (!values['merge-translations']) {
  console.log(JSON.stringify({ unchanged, modified, created, removed }, null, 2));
  process.exit(0);
}

const translationsPath = resolve(values['merge-translations']);
const translations = await readJson(translationsPath);
const oldEntries = translations.entries || {};
const newEntries = {};

// 1. unchanged：把旧 id 的译文挪到新 id
for (const { oldId, newId, en } of unchanged) {
  const old = oldEntries[oldId];
  if (old && old.zh) {
    newEntries[newId] = { en, zh: old.zh, status: old.status || 'translated' };
  } else {
    newEntries[newId] = { en, zh: '', status: 'pending' };
  }
}

// 2. modified：保留旧 zh 作参考，标记 needs-review
for (const { oldId, newId, oldEn, newEn } of modified) {
  const old = oldEntries[oldId];
  newEntries[newId] = {
    en: newEn,
    zh: old?.zh ?? '',
    status: 'needs-review',
    _previous_en: oldEn,
  };
}

// 3. created：留空，pending
for (const { id, en } of created) {
  newEntries[id] = { en, zh: '', status: 'pending' };
}

const merged = {
  _meta: {
    ...translations._meta,
    opencode_version: newCat._meta.opencode_version,
    generated_at: new Date().toISOString(),
  },
  entries: newEntries,
};

await writeJson(translationsPath, merged);
console.error(`[diff] merged into ${translationsPath}`);

if (values['output-catalog']) {
  await writeJson(resolve(values['output-catalog']), newCat);
  console.error(`[diff] catalog written to ${values['output-catalog']}`);
}
