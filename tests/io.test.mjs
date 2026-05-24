import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJson, writeJson, sha256OfFile, byteLen } from '../lib/io.mjs';

test('byteLen returns UTF-8 byte length', () => {
  assert.equal(byteLen('abc'), 3);
  assert.equal(byteLen('启用opencode tui'), 18);
  assert.equal(byteLen('启动'), 6);
});

test('readJson / writeJson roundtrip', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'i18n-'));
  const path = join(dir, 'x.json');
  await writeJson(path, { a: 1, b: '中文' });
  const got = await readJson(path);
  assert.deepEqual(got, { a: 1, b: '中文' });
  await rm(dir, { recursive: true });
});

test('writeJson uses 2-space indent and trailing newline', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'i18n-'));
  const path = join(dir, 'x.json');
  await writeJson(path, { a: 1 });
  const raw = await readFile(path, 'utf-8');
  assert.equal(raw, '{\n  "a": 1\n}\n');
  await rm(dir, { recursive: true });
});

test('sha256OfFile returns 64-char hex', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'i18n-'));
  const path = join(dir, 'x.bin');
  await writeFile(path, Buffer.from('hello'));
  const hash = await sha256OfFile(path);
  assert.equal(hash, '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  await rm(dir, { recursive: true });
});
