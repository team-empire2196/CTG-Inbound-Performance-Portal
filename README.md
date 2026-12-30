# CTG Inbound Performance Portal

A static GitHub Pages site (vanilla JS, no build step) that shows the Genex PLC
Chittagong inbound team's monthly KPIs. Two entry pages: `index.html` (agent/admin)
and `supervisor.html` (team-leader tools).

```
index.html / supervisor.html   entry pages
css/app.css                    one stylesheet
js/                            portal code (see table below)
js/core/                       shared engines: build_core.js (Excel -> JSON),
                               decrypt.js (Office Agile AES), xlsx_mini.js (xlsx reader)
vendor/                        jszip.min.js, cfb.min.js
data/                          dashboard.json, <YYYY-MM>.json, months.json  (performance data)
assets/ icons/ fonts/          logos, photos, PWA icons, Dancing Script
config.json                    backendUrl (Google Apps Script), apkUrl, voiceFormUrl, team
sw.js                          service worker (offline shell; never caches data/*.json)
scripts/                       Node CLI helpers (no dependencies; Node >= 18)
test/                          tests:  npm test   (Node built-in runner)
.github/workflows/pages.yml    deploys the whole folder to GitHub Pages
```

## Run locally

```bash
npm run serve          # http://localhost:8080  (python3 http.server)
```

or just open the GitHub Pages URL. Sessions last 8 h (30 min idle timeout) and live in
`sessionStorage` — closing the tab signs you out.

## Who can sign in

The login is a **client-side gate**: all KPI data ships in public JSON files, so this
stops a casual visitor, not a determined one. Passwords are never stored in plain text —
only salted PBKDF2-SHA256 digests (legacy unsalted SHA-256 entries still work until you
rotate them; the console warns while any remain).

| Who | Where | Preimage hashed |
|---|---|---|
| Admins | `ADMINS` in `js/auth.js` | `lowercase name + ":" + password` |
| Agents (common password) | `AGENT_COMMON` | `"agent:" + password` |
| Agents (own password) | `AGENT_OWN[eid]` | `eid + ":" + password` |
| Supervisors | `SUP_COMMON` + team list from the data | `"sup:" + password` |

## Rotate a password

```bash
node scripts/make_hash.js --admin "rakib hossain" "New Password"
node scripts/make_hash.js --agent-common "New Common Agent Password"
node scripts/make_hash.js --supervisor-common "New Sup Password"
node scripts/make_hash.js --agent 20309743 "Own Password"
node scripts/make_hash.js --help        # options (e.g. --iters)
```

Paste the printed lines into `js/auth.js`, then `git commit` + `git push`.

## Monthly data update

Two ways, same engine (`js/core/build_core.js`):

1. **In the browser (admin):** Update Data page — upload the two password-protected
   `.xlsx` files; the portal decrypts, rebuilds and publishes `data/*.json` to GitHub via
   the Contents API. The GitHub token is stored AES-GCM-encrypted, sealed with the Excel
   password, and wiped from the form afterwards.
2. **Command line:**

```bash
GX_XLSX_PASSWORD="…" node scripts/build_data.js \
  --premium "Premium 2026-12.xlsx" --mass "Mass 2026-12.xlsx"
# add --dry-run to verify without writing, --month-file 2026-12 to override the file name
```

Then commit and push — GitHub Pages redeploys automatically.

## Learning Modality (videos for everyone)

The **Learning Modality** menu (all roles) shows training videos from `data/learning.json`.
Three item kinds:

| kind | what it is | src example |
|---|---|---|
| `file` | an .mp4 in the repo's `videos/` folder — plays inside the portal | `videos/system-tour.mp4` |
| `file` (Drive-hosted) | a Google Drive mp4 shared as "anyone with link" — streams inside the portal; add `"drive": "<file id>"` so the player gets an "Open in Drive" fallback | `https://drive.google.com/uc?export=view&id=FILE_ID` |
| `youtube` | a YouTube video — embedded player | `https://youtu.be/XXXXXXXXXXX` |
| `link` | any https material (PDF, Drive, docs) — opens in a new tab | `https://…/handbook.pdf` |

The CSP on both pages already allows Drive video streaming (`media-src … drive.google.com …`).

To publish a video:

1. Put the .mp4 into `videos/` (keep each file **under 50 MB** — GitHub rejects >100 MB and
   warns above 50 MB; larger videos belong on YouTube, then use the `youtube` kind).
2. Add an entry to `data/learning.json`:
   ```json
   { "id": "system-tour", "title": "Portal System Tour", "desc": "5 min walkthrough",
     "kind": "file", "src": "videos/system-tour.mp4", "date": "2026-12-26" }
   ```
3. Commit + push — GitHub Pages redeploys. Videos are NOT cached by the service worker
   list (`data/*.json` is fetched fresh); the mp4 itself benefits from Pages' normal caching.

## Publishing checklist (one release)

1. Make the change.
2. Bump the cache-busting version together: `?v=NN` in `index.html` + `supervisor.html`,
   `G.VERSION` in `js/app.js`, `VERSION` in `sw.js`. `npm test` fails if they drift.
3. `npm test`.
4. Commit and push.

## Tests

```bash
npm test        # node --test test/
```

Covers the KPI slab scoring against the shipped data, dashboard/months consistency,
secret scanning of the data files, the credential script's PBKDF2 output, and version
hygiene (`?v=` ↔ `G.VERSION` ↔ `sw.js`).

## Notes

- `config.json` and `data/*.json` are never cached by the service worker, and are fetched
  with `cache: 'no-store'` + retry/timeout so phones never show stale months.
- The Google Apps Script backend source is **not** in this repo; ask the admin for it.
  Without a backend the forms save to the device's localStorage and the app shows a banner.
- `apkUrl` in `config.json` points at `app/Genex-CTG.apk`; keep that file in the repo (or
  update the URL) or the Android install button will 404.
