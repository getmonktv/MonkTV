// Sources: stremio-addon-sdk docs/protocol.md, docs/deep-links.md, docs/advanced.md; stremio-core
// src/addon_transport/http_transport/http_transport.rs and src/constants.rs; stremio-web ShellOpenHandler.ts and
// AddonDetailsModal.js. Every URL is synthetic.
import { describe, expect, it } from 'vitest';
import { redactForLog } from '@monktv/source-core';
import { configureUrl, installSecrets, parseInstallUrl, resourceUrl } from '../src/index';
import type { AddonInstall } from '../src/index';

const install = (url: string): AddonInstall => {
  const r = parseInstallUrl(url);
  if (!r.ok) throw new Error(r.reason);
  return r.install;
};
const problem = (url: string) => { const r = parseInstallUrl(url); return r.ok ? r.install.url : r.reason; };

describe('parseInstallUrl', () => {
  it('reads http, https and stremio links', () => {
    expect(install('https://addon.example.org/manifest.json').url).toBe('https://addon.example.org/manifest.json');
    expect(install('http://192.0.2.1:7000/manifest.json')).toMatchObject({ url: 'http://192.0.2.1:7000/manifest.json', host: '192.0.2.1:7000' });
    // docs/deep-links.md: "replace the leading https:// with stremio://".
    expect(install('stremio://my.addon.example.org/some-user-data/manifest.json').url).toBe('https://my.addon.example.org/some-user-data/manifest.json');
  });

  it('normalises the scheme, host, default port and fragment, and nothing after the host', () => {
    expect(install('  HTTPS://Addon.Example.ORG:443/Conf%7Cig=A|b/%7B%22k%22:1%7D/manifest.json?Token=aB%2f+&&x#frag \n').url)
      .toBe('https://addon.example.org/Conf%7Cig=A|b/%7B%22k%22:1%7D/manifest.json?Token=aB%2f+&&x');
    expect(install('http://a.example.org:80/manifest.json').host).toBe('a.example.org');
    expect(install('https://a.example.org:80/manifest.json').host).toBe('a.example.org:80');
  });

  it('refuses what is not an add-on manifest', () => {
    expect(problem('')).toBe('invalid-url');
    expect(problem('addon.example.org/manifest.json')).toBe('invalid-url');
    expect(problem('https://a.example.org\\@evil.example.org/manifest.json')).toBe('invalid-url');
    expect(problem('https://a.example.org/a b/manifest.json')).toBe('invalid-url');
    expect(problem('https://a.example.org:99999/manifest.json')).toBe('invalid-url');
    expect(problem(`https://a.example.org/${'x'.repeat(9000)}/manifest.json`)).toBe('invalid-url');
    expect(problem('ipfs://hash/manifest.json')).toBe('unsupported-scheme');
    expect(problem('https://user:pass@a.example.org/manifest.json')).toBe('userinfo');
    expect(problem('https://a.example.org/stremio/v1')).toBe('not-a-manifest');
    expect(problem('https://a.example.org/?u=/manifest.json')).toBe('not-a-manifest');
    expect(problem('stremio:///detail/movie/tt0066921')).toBe('not-a-manifest'); // a page of the app
  });

  it('the id is stable, differs per URL and holds nothing of it', () => {
    const a = install('https://a.example.org/secret-one/manifest.json'), b = install('https://a.example.org/secret-two/manifest.json');
    expect(a.id).toMatch(/^addon_[0-9a-f]{16}$/);
    expect(install('stremio://A.example.org/secret-one/manifest.json').id).toBe(a.id);
    expect(b.id).not.toBe(a.id);
    expect(a.id.slice(6, 14)).not.toBe(b.id.slice(6, 14));
    expect(a.id.slice(14)).not.toBe(b.id.slice(14));
    expect(a.host).toBe('a.example.org');
  });
});

describe('resourceUrl', () => {
  const a = install('https://a.example.org/conf/manifest.json/v1%2F/manifest.json?key=K%201');

  it('replaces the last /manifest.json, keeps the configuration and the query, and encodes the parts', () => {
    expect(resourceUrl(a, 'stream', 'series', 'tt0898266:9:17')).toBe('https://a.example.org/conf/manifest.json/v1%2F/stream/series/tt0898266%3A9%3A17.json?key=K%201');
    // URI_COMPONENT_ENCODE_SET: every byte but letters, digits and - _ . ! ~ * ' ( )
    expect(resourceUrl(install('https://a.example.org/manifest.json'), 'catalog', 'movie', "a/b?c#d e-_.!~*'()é%"))
      .toBe("https://a.example.org/catalog/movie/a%2Fb%3Fc%23d%20e-_.!~*'()%C3%A9%25.json");
  });

  it('writes the extra values as in docs/protocol.md', () => {
    expect(resourceUrl(install('https://a.example.org/manifest.json'), 'catalog', 'movie', 'top', [['search', 'game of thrones'], ['skip', '100']]))
      .toBe('https://a.example.org/catalog/movie/top/search=game%20of%20thrones&skip=100.json');
    expect(resourceUrl(install('https://a.example.org/manifest.json'), 'catalog', 'movie', 'top', [['genre', 'A&B=C/D']]))
      .toBe('https://a.example.org/catalog/movie/top/genre=A%26B%3DC%2FD.json');
  });

  it('refuses empty parts, dot segments and lone surrogates', () => {
    for (const bad of ['', '.', '..', '\ud800']) {
      expect(resourceUrl(a, 'catalog', bad, 'x')).toBeUndefined();
      expect(resourceUrl(a, 'catalog', 'movie', bad, [['skip', '1']])).toBeUndefined();
    }
    expect(resourceUrl(a, 'catalog', 'movie', 'x', [['search', '\udfff']])).toBeUndefined();
  });

  it('the configure page is next to the manifest', () => {
    expect(configureUrl(install('https://a.example.org/manifest.json'))).toBe('https://a.example.org/configure');
    expect(configureUrl(install('https://a.example.org/conf/manifest.json?k=1'))).toBe('https://a.example.org/conf/configure?k=1');
  });
});

describe('installSecrets', () => {
  it('masks the configuration in every request URL, also decoded', () => {
    const a = install('https://a.example.org/v1/%7B%22key%22%3A%22S3cretKey%22%7D/manifest.json?conf=S3cretConf&apikey=S3cretApi');
    const secrets = installSecrets(a);
    for (const line of [
      a.url, resourceUrl(a, 'stream', 'movie', 'tt1')!, configureUrl(a), `GET ${a.url} failed`, 'path /v1/{"key":"S3cretKey"}/stream', 'conf=S3cretConf', 'value S3cretApi',
      encodeURIComponent(a.url), JSON.stringify({ url: a.url }),
    ]) {
      const out = String(redactForLog(line, secrets));
      expect(out).not.toContain('S3cret');
      expect(String(redactForLog({ deep: [line] }.deep[0], secrets))).not.toContain('S3cret');
    }
  });

  it('does not mask short common words alone, nor the host', () => {
    const s = installSecrets(install('https://a.example.org/en/%61%62/manifest.json?hd=1'));
    expect(s).not.toContain('en');
    expect(s).not.toContain('ab');
    expect(s).not.toContain('1');
    expect(installSecrets(install('https://a.example.org/manifest.json'))).toEqual(['https://a.example.org/manifest.json']);
  });
});
