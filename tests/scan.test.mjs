import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAllOffsets, nextByteAt, extractAsciiStrings } from '../lib/scan.mjs';

test('findAllOffsets locates all occurrences', () => {
  const buf = Buffer.from('hello world hello\0bye');
  const offsets = findAllOffsets(buf, 'hello');
  assert.deepEqual(offsets, [0, 12]);
});

test('findAllOffsets returns empty when not found', () => {
  const buf = Buffer.from('hello');
  assert.deepEqual(findAllOffsets(buf, 'xyz'), []);
});

test('nextByteAt reads byte right after string', () => {
  const buf = Buffer.from('hello\0world');
  assert.equal(nextByteAt(buf, 0, 5), 0x00);
  assert.equal(nextByteAt(buf, 6, 5), undefined); // 末尾后无字节
});

test('extractAsciiStrings finds printable runs >= minLen', () => {
  const buf = Buffer.from([
    ...Buffer.from('hello'), 0,
    ...Buffer.from('xy'), 0,                 // 短于 minLen=5，应被跳过
    ...Buffer.from('start opencode tui'), 0,
  ]);
  const strings = extractAsciiStrings(buf, 5);
  const texts = strings.map(s => s.text);
  assert.ok(texts.includes('hello'));
  assert.ok(texts.includes('start opencode tui'));
  assert.ok(!texts.includes('xy'));
});

test('extractAsciiStrings records offset and next byte', () => {
  // 用 NUL (0x00) 作为终止符切分 run
  const buf = Buffer.from([
    ...Buffer.from('hello'), 0x00, ...Buffer.from('world'), 0x01,
  ]);
  const strings = extractAsciiStrings(buf, 5);
  const hello = strings.find(s => s.text === 'hello');
  assert.equal(hello.offset, 0);
  assert.equal(hello.nextByte, 0x00);
  const world = strings.find(s => s.text === 'world');
  assert.equal(world.offset, 6);
  assert.equal(world.nextByte, 0x01);
});
