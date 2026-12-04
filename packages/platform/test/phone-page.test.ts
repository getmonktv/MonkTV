import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import { phonePage, phoneValues, qrPath } from '../src/phone-page';
import type { PhoneForm } from '../src/types';

const form: PhoneForm = {
  title: 'Xtream </script><b>',
  fields: [
    { id: 'url', label: 'Server', url: true },
    { id: 'user', label: 'User' },
    { id: 'pass', label: 'Password', secret: true },
  ],
  texts: { hint: 'Type', send: 'Send', sent: 'Sent', failed: 'Not sent' },
};

describe('phone page', () => {
  it('embeds the form without closing its script, and no value', () => {
    const html = phonePage(form);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    expect(html).toContain('Xtream \\u003c/script>\\u003cb>');
    expect(html).not.toMatch(/value"?:/);
    expect(html).not.toMatch(/https?:\/\/(?!$)/);
  });

  it('reads only the form fields the phone filled, as strings', () => {
    const body = JSON.stringify({ values: { url: 'http://p.test:8080', user: 'me', pass: '', extra: 'x', mac: 1 } });
    expect(phoneValues(form, body)).toEqual({ url: 'http://p.test:8080', user: 'me' });
    expect(phoneValues(form, 'not json')).toBeUndefined();
    expect(phoneValues(form, '{"values":null}')).toBeUndefined();
    expect(phoneValues(form, JSON.stringify({ values: { url: '', user: '' } }))).toEqual({});
  });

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
