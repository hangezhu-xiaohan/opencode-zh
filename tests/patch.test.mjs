import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { preparePatch, applyPatches } from '../lib/patch.mjs';

test('preparePatch returns equal-length zh bytes', () => {
  const r = preparePatch({ en: 'start opencode tui', zh: '启用opencode tui', nextByte: 0x20 });
  assert.equal(r.status, 'ok');
  assert.equal(r.bytes.length, 18);
  assert.equal(r.bytes.toString('utf-8'), '启用opencode tui');
});

test('preparePatch pads shorter zh with space when nextByte is printable', () => {
  const r = preparePatch({ en: 'show help', zh: '帮助', nextByte: 0x20 });
  assert.equal(r.status, 'ok');
  assert.equal(r.bytes.length, 9);
  assert.equal(r.bytes.toString('utf-8'), '帮助   ');
});

test('preparePatch pads shorter zh with NUL when nextByte is NUL', () => {
  const r = preparePatch({ en: 'show help', zh: '帮助', nextByte: 0x00 });
  assert.equal(r.status, 'ok');
  assert.equal(r.bytes.length, 9);
  assert.equal(r.bytes[6], 0x00);
  assert.equal(r.bytes[7], 0x00);
  assert.equal(r.bytes[8], 0x00);
});

test('preparePatch returns overflow when zh longer than en', () => {
  const r = preparePatch({ en: 'show help', zh: '这是一个超长的中文翻译', nextByte: 0x20 });
  assert.equal(r.status, 'overflow');
  assert.equal(r.enBytes, 9);
  assert.ok(r.zhBytes > 9);
});

test('preparePatch handles empty zh as skip', () => {
  const r = preparePatch({ en: 'show help', zh: '', nextByte: 0x20 });
  assert.equal(r.status, 'skip');
});

test('applyPatches writes bytes at correct offsets', () => {
  const buf = Buffer.from('AAAAAhello worldBBBBB');
  // 'hello' 在 offset 5，长度 5
  const patches = [
    { offset: 5, bytes: Buffer.from('HELLO') },
  ];
  const out = applyPatches(buf, patches);
  assert.equal(out.toString('ascii'), 'AAAAAHELLO worldBBBBB');
  assert.equal(out.length, buf.length);
});

test('applyPatches applies multiple patches', () => {
  const buf = Buffer.from('AAAAAhello world BBBBB');
  const patches = [
    { offset: 5, bytes: Buffer.from('HELLO') },
    { offset: 11, bytes: Buffer.from('WORLD') },
  ];
  const out = applyPatches(buf, patches);
  assert.equal(out.toString('ascii'), 'AAAAAHELLO WORLD BBBBB');
});

test('applyPatches does not mutate input buffer', () => {
  const buf = Buffer.from('AAAAAhello');
  const original = Buffer.from(buf);
  applyPatches(buf, [{ offset: 5, bytes: Buffer.from('HELLO') }]);
  assert.deepEqual(buf, original);
});
