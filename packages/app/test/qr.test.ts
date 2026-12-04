import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import { qrPath } from '../src/ui/qrPath';

describe('qrPath', () => {
  it('draws exactly the QR modules', () => {
    const url = 'http://192.168.1.20:41234/Zx8vQ2mN4pR7tW1yB3cD5e';
    const { size, path } = qrPath(url);
    const { data } = encode(url, { ecc: 'M', border: 0 });
    expect(size).toBe(data.length);
    const drawn = data.map((r) => r.map(() => false));
    for (const m of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)) {
      const [x, y, w] = [Number(m[1]), Number(m[2]), Number(m[3])];
      for (let i = x; i < x + w; i++) drawn[y]![i] = true;
    }
    expect(drawn).toEqual(data);
  });
});
