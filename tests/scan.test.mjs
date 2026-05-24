import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAllOffsets, nextByteAt, extractAsciiStrings, findSeedOffsets, extractQuotedFromRun } from '../lib/scan.mjs';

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

test('findSeedOffsets locates seeds embedded inside a large ASCII run', () => {
  // 模拟 Bun 打包：一大段 JS 源码里嵌着目标短串，全可打印 ASCII
  const big = 'var x={describe:"start opencode tui",foo:"bar"};';
  const buf = Buffer.concat([Buffer.alloc(100, 0xAB), Buffer.from(big), Buffer.from([0x00])]);
  const seeds = ['start opencode tui'];
  const hits = findSeedOffsets(buf, seeds);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].text, 'start opencode tui');
  assert.equal(hits[0].offset, 100 + big.indexOf('start opencode tui'));
  assert.equal(hits[0].nextByte, 0x22); // 紧跟的 '"'
});

test('findSeedOffsets returns multiple offsets when seed repeats', () => {
  const buf = Buffer.from('AAA foo BBB foo CCC');
  const hits = findSeedOffsets(buf, ['foo']);
  assert.equal(hits.length, 2);
  assert.deepEqual(hits.map((h) => h.offset), [4, 12]);
});

test('findSeedOffsets returns empty when seed not present', () => {
  const buf = Buffer.from('hello world');
  const hits = findSeedOffsets(buf, ['xyz', 'foobar']);
  assert.deepEqual(hits, []);
});

test('extractQuotedFromRun extracts describe values from a run', () => {
  const big = 'var x={describe:"start opencode tui"};var y={describe:"show help"};';
  const buf = Buffer.concat([Buffer.alloc(50, 0xAB), Buffer.from(big), Buffer.from([0x00])]);
  const patterns = [
    { name: 'yargs.describe', regex: /describe:"([^"\\]+)"/ },
  ];
  const results = extractQuotedFromRun(buf, 50, big, patterns);
  assert.equal(results.length, 2);
  assert.deepEqual(results.map((r) => r.text), ['start opencode tui', 'show help']);
  // 校验 offset 指向真实字节
  const first = results[0];
  const actual = buf.subarray(first.offset, first.offset + first.text.length).toString('utf-8');
  assert.equal(actual, 'start opencode tui');
});

test('extractQuotedFromRun returns empty when no matches', () => {
  const big = 'var x={foo:"bar"};';
  const buf = Buffer.concat([Buffer.alloc(10, 0xAB), Buffer.from(big), Buffer.from([0x00])]);
  const patterns = [
    { name: 'yargs.describe', regex: /describe:"([^"\\]+)"/ },
  ];
  const results = extractQuotedFromRun(buf, 10, big, patterns);
  assert.deepEqual(results, []);
});
