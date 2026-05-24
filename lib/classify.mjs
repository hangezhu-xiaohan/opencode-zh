import { readFile } from 'node:fs/promises';

/**
 * 从 filters/*.txt 加载过滤规则。
 * seeds.txt: 每行一个明文锚串（# 开头为注释）
 * blocklist.txt: 每行一个 JS 正则源码
 * allowlist.txt: 同 blocklist
 */
export async function loadFilters(filtersDir) {
  const seeds = await readLines(`${filtersDir}/seeds.txt`);
  const blocklistRaw = await readLines(`${filtersDir}/blocklist.txt`);
  const allowlistRaw = await readLines(`${filtersDir}/allowlist.txt`);
  return {
    seeds,
    blocklist: blocklistRaw.map((p) => new RegExp(p)),
    allowlist: allowlistRaw.map((p) => new RegExp(p)),
  };
}

async function readLines(path) {
  try {
    const raw = await readFile(path, 'utf-8');
    return raw
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
  } catch {
    return [];
  }
}

// 已知 seed → category 映射的启发式
const TOOL_DESC_HINTS = [
  'Lists files',
  'Performs exact',
  'Read a file',
  'Fast file pattern',
  'Fast content search',
  'Executes a given bash',
  'Writes a file',
  'Fetches content',
  'Launch a new agent',
  'Create and maintain',
  'Use this tool when',
];

const CMD_DESC_HINTS = [
  'start opencode',
  'generate shell',
  'manage ',
  'show ',
  'starts a headless',
  'list all',
  'export session',
  'import session',
  'upgrade opencode',
  'uninstall opencode',
  'install plugin',
  'database tools',
  'attach to',
  'run opencode',
  'debugging and',
  'fetch and checkout',
];

function inferCategory(text) {
  if (text.startsWith('You are OpenCode')) return 'system_prompt';
  if (TOOL_DESC_HINTS.some((h) => text.startsWith(h) || text.includes(h))) {
    return 'tool.description';
  }
  if (CMD_DESC_HINTS.some((h) => text.startsWith(h))) {
    return 'cli.command_desc';
  }
  return 'other';
}

function matchesAny(text, regexes) {
  return regexes.some((re) => re.test(text));
}

/**
 * 对一条字符串做分级。
 * 返回 { tier, included, category, blockedBy }
 *   tier: 1 / 2 / 3
 *   included: 是否纳入 catalog
 *   category: 见 inferCategory
 *   blockedBy: 'blocklist' 或 undefined
 */
export function classify(text, filters) {
  const inAllowlist = matchesAny(text, filters.allowlist);
  if (!inAllowlist && matchesAny(text, filters.blocklist)) {
    return { tier: 0, included: false, category: 'blocked', blockedBy: 'blocklist' };
  }

  const category = inferCategory(text);

  // Tier 1: 命中 seed
  if (filters.seeds.includes(text) || filters.seeds.some((s) => text.startsWith(s))) {
    return { tier: 1, included: true, category };
  }

  // Tier 2: 中等置信句子
  const looksLikeSentence =
    text.length >= 30 &&
    text.length <= 300 &&
    /^[A-Z][a-z]/.test(text) &&
    /[.?!]$/.test(text) &&
    !/[{}<>\\]/.test(text) &&
    !/\b[A-Z]{3,}\b/.test(text);
  if (looksLikeSentence) {
    return { tier: 2, included: true, category };
  }

  // Tier 3: 其余
  return { tier: 3, included: true, category };
}
