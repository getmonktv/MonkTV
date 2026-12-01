# Gate Q2: media-captions (verifica del 2026-11-27)

Regola (DOMANDE-01 Q2, GIUDICI-02 build spec 7): adottare media-captions per i sidecar SRT solo se mantenuta e collaudata.

| Controllo | Risultato | Fonte |
|---|---|---|
| Ultima pubblicazione npm | 1.0.4 il 2024-07-29 (oltre 28 mesi fa) | `npm view media-captions time` |
| Dist-tag `latest` | **0.0.18** (2023-06-15); la 1.x è solo sul tag `next` | `npm view media-captions dist-tags` |
| Attività del repo | ultimi commit su vidstack/media-captions: 2024-07-29; non archiviato | GitHub API, `commits?per_page=3` |
| Issue aperte | 4 | GitHub API |
| Download settimanali | ~702.000 (soprattutto come dipendenza di vidstack) | api.npmjs.org, 2026-11-20..26 |
| Parse al target (es-check) | non eseguito: il gate fallisce già sulla manutenzione | |

**Esito: NON SUPERATO.** Molto usata ma ferma da oltre due anni, e il tag `latest` punta ancora a una 0.0.x.

Conseguenze applicate (build spec 7, ramo "fails"):
- v1 resta solo WebVTT (`<track>`); niente subpath `@monktv/player-web/subs/srt`, nessun peer media-captions.
- Un sidecar SRT o ASS senza parser fallisce con un errore tipizzato non fatale. Il codice è quello già esistente
  nella tassonomia, `UNSUPPORTED_SUBTITLE_FORMAT` (il build spec lo chiama 'SUBTITLE_FORMAT_UNSUPPORTED'; non ho
  rinominato il codice per non rompere l'API).
- ASS senza @monktv/player-subs-ass non degrada a testo: non c'è un parser. Con subs-ass dove mancano OffscreenCanvas o WASM succede la stessa cosa.
- TTML, SRT e SSA restano possibili solo quando l'engine è Shaka (addTextTrackAsync).
- tests/no-peer-imports.mjs blocca comunque `media-captions` e `jassub` negli entry base, così un'adozione futura non può finire nel root.

Da rifare quando media-captions pubblica una 1.x su `latest` o riprende l'attività.
