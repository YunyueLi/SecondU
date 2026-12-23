/**
 * Lightweight Chinese pinyin initials & substring search helper.
 * Uses built-in Intl.Collator('zh-Hans-CN-u-co-pinyin') so even rare CJK names
 * resolve accurately with zero external dependencies.
 */

const PINYIN_ANCHORS: ReadonlyArray<readonly [string, string]> = [
  ['a', '阿'],
  ['b', '八'],
  ['c', '嚓'],
  ['d', '哒'],
  ['e', '妸'],
  ['f', '发'],
  ['g', '旮'],
  ['h', '哈'],
  ['j', '讥'],
  ['k', '咔'],
  ['l', '垃'],
  ['m', '妈'],
  ['n', '拿'],
  ['o', '噢'],
  ['p', '啪'],
  ['q', '期'],
  ['r', '然'],
  ['s', '撒'],
  ['t', '塌'],
  ['w', '挖'],
  ['x', '昔'],
  ['y', '压'],
  ['z', '匝'],
];

const POLYPHONES: Readonly<Record<string, readonly string[]>> = {
  乐: ['l', 'y'],
  曾: ['z', 'c'],
  单: ['s', 'd'],
  粘: ['n', 'z'],
  仇: ['q', 'c'],
  解: ['x', 'j'],
  查: ['z', 'c'],
  重: ['c', 'z'],
  长: ['c', 'z'],
  缪: ['m'],
  翟: ['z', 'd'],
  沈: ['s'],
  区: ['o', 'q'],
  晟: ['s', 'c'],
  茜: ['q', 'x'],
  行: ['x', 'h'],
  朝: ['c', 'z'],
  调: ['d', 't'],
  柏: ['b', 'p'],
  盖: ['g'],
  朴: ['p'],
  繁: ['p', 'f'],
  折: ['s', 'z'],
};

const zhCollator = new Intl.Collator('zh-Hans-CN-u-co-pinyin');
const charCache = new Map<string, readonly string[]>();
const initialsCache = new Map<string, readonly string[]>();

function charInitials(ch: string): readonly string[] {
  const cached = charCache.get(ch);
  if (cached) return cached;
  let result: readonly string[] = [];
  if (/[a-zA-Z0-9]/u.test(ch)) {
    result = [ch.toLowerCase()];
  } else if (/[\u4e00-\u9fff\u3400-\u4dbf]/u.test(ch)) {
    if (POLYPHONES[ch]) {
      result = POLYPHONES[ch];
    } else if (zhCollator.compare(ch, PINYIN_ANCHORS[0][1]) < 0) {
      result = ['a'];
    } else {
      for (let i = PINYIN_ANCHORS.length - 1; i >= 0; i -= 1) {
        if (zhCollator.compare(ch, PINYIN_ANCHORS[i][1]) >= 0) {
          result = [PINYIN_ANCHORS[i][0]];
          break;
        }
      }
    }
  }
  if (charCache.size < 4096) charCache.set(ch, result);
  return result;
}

export function getZhInitials(text: string): readonly string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const cached = initialsCache.get(clean);
  if (cached) return cached;
  let acc: string[] = [''];
  for (const ch of clean) {
    const opts = charInitials(ch);
    if (opts.length === 0) continue;
    const next: string[] = [];
    for (const prefix of acc) {
      for (const letter of opts) {
        if (next.length < 16) next.push(prefix + letter);
      }
    }
    acc = next;
  }
  const result = acc.filter(Boolean);
  if (initialsCache.size < 4096) initialsCache.set(clean, result);
  return result;
}

function isOrderedSubsequence(needle: string, haystack: string): boolean {
  let j = 0;
  for (let i = 0; i < haystack.length && j < needle.length; i += 1) {
    if (haystack[i] === needle[j]) j += 1;
  }
  return j === needle.length;
}

function matchesSingleToken(token: string, fields: readonly (string | undefined)[]): boolean {
  const isAsciiQuery = /^[a-z0-9]+$/u.test(token);
  for (const raw of fields) {
    if (!raw) continue;
    const lower = raw.toLowerCase();
    if (lower.includes(token)) return true;
    if (isAsciiQuery && token.length >= 2) {
      const variants = getZhInitials(raw);
      for (const initials of variants) {
        if (initials.includes(token)) return true;
        if (token.length >= 2 && initials.length <= 8 && isOrderedSubsequence(token, initials)) {
          return true;
        }
      }
    } else if (isAsciiQuery && token.length === 1) {
      const variants = getZhInitials(raw);
      if (variants.some(initials => initials.startsWith(token))) return true;
    }
  }
  return false;
}

export function matchesZhQuery(
  query: string,
  ...fields: ReadonlyArray<string | readonly string[] | undefined>
): boolean {
  const trimmed = String(query || '')
    .trim()
    .toLowerCase();
  if (!trimmed) return true;
  const flat: string[] = [];
  for (const field of fields) {
    if (!field) continue;
    if (Array.isArray(field)) {
      for (const item of field) {
        if (item) flat.push(item);
      }
    } else if (typeof field === 'string') {
      flat.push(field);
    }
  }
  const tokens = trimmed.split(/\s+/u).filter(Boolean);
  return tokens.every(token => matchesSingleToken(token, flat));
}
