# Opt-in live smoke (DESIGN §7.4)

```sh
MONKTV_LIVE_M3U_FILE=/abs/path/to/file-with-one-get.php-url pnpm smoke:live
```

Node only, never in CI, skipped without `MONKTV_LIVE_M3U_FILE`. One global semaphore: one request at a time, at least
250 ms apart, 15 s timeout each. Sequence: `detectInput` → probe → 3 category lists → 3 stream lists → `get_vod_info` →
`get_series_info` (a series of the smallest category) → `get_short_epg` → `get_simple_data_table` (an archive channel) →
up to 20 logo GETs. `MONKTV_LIVE_XMLTV=1` adds one `xmltv.php` download (bytes only).

`MONKTV_LIVE_PLAY=1` opens one live, one movie and one timeshift URL with `redirect: 'manual'` and a 64 KiB range read (no
decoding, no audio device), only when the probe reports at least 2 free connection slots. **Run it only with the user's
explicit approval**; the provider allows few connections, so never run the smoke next to anything else using that account.

Privacy: the URL stays in memory; output lines and `test-results/live-smoke.json` (gitignored) show URLs through
`redactUrl` and host/user/password as `HOST`/`***`; the script ends by scanning both for the credential substrings and
exits non-zero if one is found (or if more than one request was ever in flight). Output: counts, timings, fill rates,
caps hit per device class, a hot-snapshot size estimate, logo sizes, and (PLAY only) redirect classes `https`/`http`/`+ip`.
