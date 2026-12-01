# @monktv/meta-mdblist

Public MDBList lists as TMDB ids, read without a key from `https://mdblist.com/lists/{user}/{list}/json`, as ARVIO does.
A provider with `byTmdb` (TMDB) supplies the cards.

- **The endpoint is not documented.** MDBList's terms neither allow nor forbid this use. It can change or stop at any time: a
  failure returns `undefined`, and the app hides the row or uses TMDB's own list. A refusal is never worked around.
- **Not for browsers.** The answers had no `Access-Control-Allow-Origin` (2026-11-30), so the web build does not include it.
  The Tizen and webOS apps do: whether an installed app may read the answers was not tried on a TV. If not, one request
  fails and the app uses TMDB's lists.
- The lists belong to MDBList users, who can change or delete them. No query string is sent (`robots.txt`: `Disallow: /*?*`).
- What MDBList receives: the IP address and which list is read. Not the titles that are opened.
