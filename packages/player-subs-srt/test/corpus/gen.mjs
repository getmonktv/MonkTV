// Regenerates the synthetic SRT corpus in this folder: `node packages/player-subs-srt/test/corpus/gen.mjs`.
// Every file is written by us (no third-party test files). The files are committed so the exact bytes (BOMs, CR, CRLF,
// UTF-16, windows-1252, trailing blanks) are visible to reviewers; this script documents how each one was made.
// Expectations live in ../cases.ts.
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = (name, data) => writeFileSync(resolve(here, name), data);
const L = (s) => s.replace(/^\n/, '');
const crlf = (s) => s.replace(/\n/g, '\r\n');
const NBSP = ' ';

const base = L(`
1
00:00:01,000 --> 00:00:02,500
Hello there

2
00:00:03,000 --> 00:00:04,000
General greeting
`);

// ── The R-srt cases (docs/research/srt.md, "Corpus results"), rewritten ────────────────────────────────────────
out('lf-basic.srt', base);
out('crlf.srt', crlf(base));
out('utf8-bom.srt', '﻿' + base);
out('bom-crlf.srt', '﻿' + crlf(base));
out('cr-only.srt', base.replace(/\n/g, '\r'));
out('missing-blank-line.srt', base.replace('Hello there\n\n2', 'Hello there\n2'));
out('dot-ms.srt', base.replace(/,(\d{3})/g, '.$1'));
out('mixed-comma-dot.srt', base.replace('00:00:03,000', '00:00:03.000'));
out('one-digit-hour.srt', base.replace(/00:00:0/g, '0:00:0'));
out('hours-100-only.srt', L(`
1
100:00:01,000 --> 100:00:02,000
Much later
`));
out('hours-100-mixed.srt', L(`
1
00:00:01,000 --> 00:00:02,000
Early

2
100:00:01,000 --> 100:00:02,000
Much later
`));
out('hours-25.srt', L(`
1
25:00:01,000 --> 25:00:02,000
Next day
`));
out('overlap.srt', L(`
1
00:00:01,000 --> 00:00:05,000
Long one

2
00:00:02,000 --> 00:00:03,000
Short one
`));
out('end-before-start.srt', L(`
1
00:00:05,000 --> 00:00:01,000
Backwards

2
00:00:06,000 --> 00:00:07,000
Forwards
`));
out('negative-time.srt', L(`
1
-00:00:01,000 --> 00:00:01,000
Negative

2
00:00:06,000 --> 00:00:07,000
Positive
`));
out('html-tags.srt', L(`
1
00:00:01,000 --> 00:00:02,000
<i>slanted</i> <b>heavy</b> <u>under</u> <font color="#00ff00">green</font>
`));
out('ass-an8.srt', L(`
1
00:00:01,000 --> 00:00:02,000
{\\an8}On top

2
00:00:03,000 --> 00:00:04,000
{\\i1}Tilted{\\i0} words
`));
out('multi-line.srt', L(`
1
00:00:01,000 --> 00:00:02,000
first
second
third
`));
out('index-gaps.srt', base.replace(/^1$/m, '7').replace(/^2$/m, '42'));
out('missing-index.srt', L(`
00:00:01,000 --> 00:00:02,500
Hello there

00:00:03,000 --> 00:00:04,000
General greeting
`));
out('numeric-text-line.srt', L(`
1
00:00:01,000 --> 00:00:02,500
2049

2
00:00:03,000 --> 00:00:04,000
General greeting
`));
out('extra-blank-lines.srt', `\n\n${base.replace('Hello there\n\n', 'Hello there\n\n\n  \n\t\n')}\n\n\n`);
out('trailing-garbage.srt', base + '\nnot a cue at all\n\n<eof noise>\n');
out('garbage-block.srt', base.replace('Hello there\n\n', 'Hello there\n\nnoise noise\n\n'));
out('no-trailing-newline.srt', base.trimEnd());
out('coords.srt', L(`
1
00:00:01,000 --> 00:00:02,500  X1:100 X2:200 Y1:10 Y2:20
Positioned

2
00:00:03,000 --> 00:00:04,000
General greeting
`));
out('loose-arrow.srt', L(`
1
00:00:01,000-->00:00:02,500
Tight arrow
`));
out('two-digit-ms.srt', L(`
1
00:00:01,50 --> 00:00:02,5
Short fractions
`));
out('empty-cue-text.srt', L(`
1
00:00:01,000 --> 00:00:02,500


2
00:00:03,000 --> 00:00:04,000
General greeting
`));

// ── Additions (DESIGN §7.1, unit w1-subs-srt) ─────────────────────────────────────────────────────────────────
out('index-trailing-blank.srt', base.replace(/^1$/m, '1 ').replace(/^2$/m, '2\t'));
out('timing-trailing-space.srt', base.replace('00:00:02,500', '00:00:02,500 ').replace('00:00:04,000', '00:00:04,000  '));
out('trailing-nbsp.srt', base.replace(/^1$/m, '1' + NBSP).replace('00:00:04,000', '00:00:04,000' + NBSP).replace('there', 'there' + NBSP));
out('crlf-trailing-space.srt', crlf(base.replace(/^1$/m, '1 ').replace('00:00:02,500', '00:00:02,500 ').replace('greeting', 'greeting ')));
const accented = L(`
1
00:00:01,000 --> 00:00:02,000
Café crème À bientôt

2
00:00:03,000 --> 00:00:04,000
Naïve → façade
`);
const utf16 = (s, le) => {
  const b = Buffer.alloc(2 + s.length * 2);
  b[0] = le ? 0xff : 0xfe;
  b[1] = le ? 0xfe : 0xff;
  for (let i = 0; i < s.length; i++) {
    if (le) b.writeUInt16LE(s.charCodeAt(i), 2 + i * 2);
    else b.writeUInt16BE(s.charCodeAt(i), 2 + i * 2);
  }
  return b;
};
out('utf16le-bom.srt', utf16(crlf(accented), true));
out('utf16be-bom.srt', utf16(accented, false));
// windows-1252 bytes written by hand: é=E9 è=E8 €=80 ’=92 (latin1 alone would turn 80/92 into C1 controls).
const cp1252 = { 'é': 0xe9, 'è': 0xe8, '€': 0x80, '’': 0x92 };
const w1252 = L(`
1
00:00:01,000 --> 00:00:02,000
Café crème, 5 €

2
00:00:03,000 --> 00:00:04,000
It’s late
`);
out('windows-1252.srt', Buffer.from(Array.from(crlf(w1252), (ch) => cp1252[ch] ?? ch.charCodeAt(0))));
out('arrow-in-text.srt', L(`
1
00:00:01,000 --> 00:00:02,000
left --> right

2
00:00:03,000 --> 00:00:04,000
-->
`));
out('leading-space-index.srt', base.replace(/^2$/m, ' 2'));
out('empty.srt', '');
out('garbage-only.srt', '<html><body>404 Not Found</body></html>\n\nnothing to see here\n');
const partial = Array.from({ length: 10 }, (_, i) => {
  const s = String(i * 2 + 1).padStart(2, '0');
  const e = String(i * 2 + 2).padStart(2, '0');
  // Cues 4, 6 and 8 lose their index line: subsrt-ts drops them silently, the drop guard counts them.
  return `${i === 3 || i === 5 || i === 7 ? '' : `${i + 1}\n`}00:00:${s},000 --> 00:00:${e},000\nLine ${i + 1}\n`;
}).join('\n');
out('partial.srt', partial);
console.log('corpus written to', here);
