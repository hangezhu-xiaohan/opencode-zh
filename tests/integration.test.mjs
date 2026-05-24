import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, mkdir, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Buffer } from 'node:buffer';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '..');

test('end-to-end: extract → apply → bytes are correctly replaced', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'i18n-e2e-'));

  // 构造 mock 二进制：填充随机字节 + 嵌入一条已知 seed
  const prefix = Buffer.alloc(1024, 0xAB);
  const seed = Buffer.from('start opencode tui');
  const middle = Buffer.alloc(512, 0xCD);
  const tail = Buffer.from('Lists files in current directory');
  const mockBin = Buffer.concat([prefix, seed, Buffer.from([0x20]), middle, tail, Buffer.from([0x00])]);

  const binPath = join(workDir, 'mock-opencode');
  await writeFile(binPath, mockBin);

  // 准备项目副本
  const projDir = join(workDir, 'proj');
  await mkdir(join(projDir, 'bin'), { recursive: true });
  await mkdir(join(projDir, 'lib'), { recursive: true });
  await mkdir(join(projDir, 'filters'), { recursive: true });
  await mkdir(join(projDir, 'catalog'), { recursive: true });

  for (const f of ['bin/extract.mjs', 'bin/apply.mjs',
                   'lib/scan.mjs', 'lib/classify.mjs', 'lib/io.mjs', 'lib/patch.mjs',
                   'filters/seeds.txt', 'filters/blocklist.txt', 'filters/allowlist.txt']) {
    await copyFile(join(PROJECT_ROOT, f), join(projDir, f));
  }
  await writeFile(join(projDir, '.opencode-version'), 'mock-1.0\n');

  // 跑 extract
  const stringsPath = join(workDir, 'strings.json');
  const extract = spawnSync('node', [
    join(projDir, 'bin/extract.mjs'),
    '--binary', binPath,
    '--output', stringsPath,
  ], { encoding: 'utf-8' });
  assert.equal(extract.status, 0, `extract failed: ${extract.stderr}`);

  const strings = JSON.parse(await readFile(stringsPath, 'utf-8'));
  const ids = Object.keys(strings.entries);
  const tuId = ids.find((k) => strings.entries[k].en === 'start opencode tui');
  const lsId = ids.find((k) => strings.entries[k].en === 'Lists files in current directory');
  assert.ok(tuId, 'start opencode tui entry not found');
  assert.ok(lsId, 'Lists files entry not found');

  // 验证 offset 指向真实字节位置
  assert.equal(strings.entries[tuId].offsets[0], 1024,
    'tu offset should be 1024 (prefix length)');

  // 准备 zh-CN.json
  const translations = {
    _meta: { opencode_version: 'mock-1.0', encoding: 'utf-8' },
    entries: {
      [tuId]: { en: 'start opencode tui', zh: '启用opencode tui', status: 'translated' },
    },
  };
  const translationsPath = join(workDir, 'zh-CN.json');
  await writeFile(translationsPath, JSON.stringify(translations, null, 2));

  // 跑 apply
  const outBin = join(workDir, 'mock-opencode-zh');
  const apply = spawnSync('node', [
    join(projDir, 'bin/apply.mjs'),
    '--binary', binPath,
    '--catalog', stringsPath,
    '--translations', translationsPath,
    '--output', outBin,
  ], { encoding: 'utf-8' });
  assert.equal(apply.status, 0, `apply failed: ${apply.stderr}`);

  // 校验：输出大小不变，且 1024 偏移处变成了启用opencode tui 的 UTF-8 字节
  const patched = await readFile(outBin);
  assert.equal(patched.length, mockBin.length, 'size changed');

  const expectedZh = Buffer.from('启用opencode tui', 'utf-8');
  const actualAtOffset = patched.subarray(1024, 1024 + expectedZh.length);
  assert.deepEqual(actualAtOffset, expectedZh, 'bytes not replaced correctly');

  // tail 部分（未翻译）必须保持不变
  const tailStart = 1024 + 18 + 1 + 512;
  const tailActual = patched.subarray(tailStart, tailStart + tail.length);
  assert.deepEqual(tailActual, tail, 'unrelated bytes were modified');

  await rm(workDir, { recursive: true });
});
