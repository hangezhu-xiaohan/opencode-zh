import { Buffer } from 'node:buffer';

/**
 * 在 buf 中查找 needle 的所有字节偏移。
 * needle 可以是字符串（按 UTF-8 编码）或 Buffer。
 */
export function findAllOffsets(buf, needle) {
  const needleBuf = Buffer.isBuffer(needle) ? needle : Buffer.from(needle, 'utf-8');
  const offsets = [];
  let from = 0;
  while (from <= buf.length - needleBuf.length) {
    const idx = buf.indexOf(needleBuf, from);
    if (idx === -1) break;
    offsets.push(idx);
    from = idx + 1;
  }
  return offsets;
}

/**
 * 读出 offset 处长度为 length 的字符串紧邻的下一个字节。
 * 越界返回 undefined。
 */
export function nextByteAt(buf, offset, length) {
  const idx = offset + length;
  if (idx >= buf.length) return undefined;
  return buf[idx];
}

/**
 * 提取 buf 中所有长度 >= minLen 的"可打印 ASCII run"。
 * 可打印定义：0x20 <= byte <= 0x7E（含空格到 ~）。
 * 返回 [{ text, offset, nextByte }]，每条 run 仅记录一次。
 */
export function extractAsciiStrings(buf, minLen = 8) {
  const results = [];
  let start = -1;
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    const isPrintable = b >= 0x20 && b <= 0x7E;
    if (isPrintable) {
      if (start === -1) start = i;
    } else {
      if (start !== -1 && i - start >= minLen) {
        results.push({
          text: buf.toString('ascii', start, i),
          offset: start,
          nextByte: b,
        });
      }
      start = -1;
    }
  }
  if (start !== -1 && buf.length - start >= minLen) {
    results.push({
      text: buf.toString('ascii', start, buf.length),
      offset: start,
      nextByte: undefined,
    });
  }
  return results;
}

/**
 * 给定 seed 字符串数组，在 buf 中直接定位每条 seed 的所有偏移。
 * 与 extractAsciiStrings 不同：它不要求 seed 是独立的 ASCII run，
 * 也能命中嵌在大 run（如打包后的 JS 源码字面量）内部的子串。
 *
 * 返回 [{ text, offset, nextByte }]，每个偏移一条记录。
 */
export function findSeedOffsets(buf, seeds) {
  const results = [];
  for (const seed of seeds) {
    const seedBuf = Buffer.from(seed, 'utf-8');
    const offsets = findAllOffsets(buf, seedBuf);
    for (const offset of offsets) {
      results.push({
        text: seed,
        offset,
        nextByte: nextByteAt(buf, offset, seedBuf.length),
      });
    }
  }
  return results;
}

/**
 * 对单条 ASCII run（如 Bun 打包后的 JS 源码段）用正则提取候选短串。
 * patterns: [{ name, regex }]，regex 必须含 capture group 1（待提取的内容）。
 * 返回 [{ text, offset, nextByte, source }]，offset 是相对 buf 的全局字节偏移。
 *
 * 用于挖出 describe:"start opencode tui" 这类嵌入字面量。
 */
export function extractQuotedFromRun(buf, runStart, runText, patterns) {
  const results = [];
  for (const { name, regex } of patterns) {
    // 必须用 global flag
    const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g');
    let m;
    while ((m = re.exec(runText)) !== null) {
      const captured = m[1];
      if (!captured) continue;
      // 计算 captured 在 runText 里的局部偏移
      const localIdx = m.index + m[0].indexOf(captured);
      const globalOffset = runStart + localIdx;
      // 校验：global 位置上的字节是否真等于 captured
      const verifyBuf = buf.subarray(globalOffset, globalOffset + Buffer.byteLength(captured, 'utf-8'));
      if (verifyBuf.toString('utf-8') !== captured) continue;
      results.push({
        text: captured,
        offset: globalOffset,
        nextByte: nextByteAt(buf, globalOffset, Buffer.byteLength(captured, 'utf-8')),
        source: name,
      });
    }
  }
  return results;
}
