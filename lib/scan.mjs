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
