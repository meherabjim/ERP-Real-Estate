import { describe, expect, it } from 'vitest';
import { deviceWords } from '../src/lib/device';

const en = (a: string) => deviceWords(a).map((w) => w[1]).join(' · ');

describe('device words for the login records', () => {
  it('names the kind of device, its system and the browser', () => {
    expect(en('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Computer · Windows · Edge');
    expect(en('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('Phone · Android · Chrome');
    expect(en('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1')).toBe('Phone · iPhone/iPad · Safari');
    expect(en('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0; rv:131.0) Gecko/20100101 Firefox/131.0')).toBe('Computer · Mac · Firefox');
  });

  it('says when the device is not known', () => {
    expect(en('')).toBe('Unknown device');
  });
});
