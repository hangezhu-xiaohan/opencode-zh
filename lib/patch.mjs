import { Buffer } from 'node:buffer';

/**
 * 输入：{ en, zh, nextByte }
 * 输出：
 *   { status: 'ok', bytes: Buffer }       — 准备好的等长替换字节
 *   { status: 'overflow', enBytes, zhBytes }
 *   { status: 'skip' }                    — zh 为空，跳过
 */
export function preparePatch({ en, zh, nextByte }) {
  if (zh == null || zh === '') {
    return { status: 'skip' };
  }
  const enBytes = Buffer.byteLength(en, 'utf-8');
  const zhBuf = Buffer.from(zh, 'utf-8');
  const zhBytes = zhBuf.length;

  if (zhBytes > enBytes) {
    return { status: 'overflow', enBytes, zhBytes };
  }
  if (zhBytes === enBytes) {
    return { status: 'ok', bytes: zhBuf };
  }
  // 需要补齐
  const padByte = nextByte === 0x00 ? 0x00 : 0x20;
  const padding = Buffer.alloc(enBytes - zhBytes, padByte);
  return { status: 'ok', bytes: Buffer.concat([zhBuf, padding]) };
}

/**
 * 把 patches: [{ offset, bytes }] 应用到 buf 的副本上。
 * 不修改输入 buf。
 */
export function applyPatches(buf, patches) {
  const out = Buffer.from(buf);
  for (const p of patches) {
    p.bytes.copy(out, p.offset);
  }
  return out;
}
