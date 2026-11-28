// The only file that imports htmlparser2 (judges' ruling J2): a tiny SAX interface, so `sax` can replace the
// parser by rewriting this file alone. Documented API only: `new Parser(handlers, options)`, `write()`, `end()`.
// In xmlMode CDATA sections arrive as text and self-closing tags fire onclosetag; entities are decoded in text and
// attribute values. At end() htmlparser2 closes still-open elements (innermost first) through onclosetag.
import { Parser } from 'htmlparser2';

export interface SaxHandlers {
  onopentag(name: string, attrs: Record<string, string>): void;
  ontext(text: string): void;
  onclosetag(name: string): void;
}
export interface Sax { write(chunk: string): void; end(): void }

export function createSax(h: SaxHandlers): Sax {
  const p = new Parser(
    { onopentag: (n, a) => h.onopentag(n, a), ontext: (t) => h.ontext(t), onclosetag: (n) => h.onclosetag(n) },
    { xmlMode: true, decodeEntities: true },
  );
  return { write: (s) => p.write(s), end: () => p.end() };
}
