import type { Name } from './names';

/** Turns a browser's description of itself into words: the kind of device, its system and the browser. */
export function deviceWords(agent: string): Name[] {
  const a = agent || '';
  if (!a) return [['অজানা ডিভাইস', 'Unknown device']];
  const kind: Name = /iPad|Tablet/i.test(a) ? ['ট্যাবলেট', 'Tablet']
    : /Mobi|Android|iPhone/i.test(a) ? ['মোবাইল', 'Phone'] : ['কম্পিউটার', 'Computer'];
  const system: Name | null = /Windows/i.test(a) ? ['উইন্ডোজ', 'Windows']
    : /Android/i.test(a) ? ['অ্যান্ড্রয়েড', 'Android']
      : /iPhone|iPad|iOS/i.test(a) ? ['আইফোন/আইপ্যাড', 'iPhone/iPad']
        : /Mac OS|Macintosh/i.test(a) ? ['ম্যাক', 'Mac']
          : /Linux|CrOS/i.test(a) ? ['লিনাক্স', 'Linux'] : null;
  const browser: Name | null = /Edg\//.test(a) ? ['এজ', 'Edge']
    : /OPR\/|Opera/.test(a) ? ['অপেরা', 'Opera']
      : /SamsungBrowser/.test(a) ? ['স্যামসাং ব্রাউজার', 'Samsung Internet']
        : /Firefox|FxiOS/.test(a) ? ['ফায়ারফক্স', 'Firefox']
          : /Chrome|CriOS/.test(a) ? ['ক্রোম', 'Chrome']
            : /Safari/.test(a) ? ['সাফারি', 'Safari'] : null;
  return [kind, system, browser].filter((x): x is Name => x !== null);
}
