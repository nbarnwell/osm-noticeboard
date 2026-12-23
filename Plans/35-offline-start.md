# Make the board work when it starts without an internet connection (#35)

Implement with the **implement-plan** skill.

## Goal

`public/index.html` loads Bootstrap, Luxon, Knockout and the Nunito Sans font from other websites. If the board starts offline and Chromium has no cached copies, `public/index.js` stops at line 9 (`luxon is not defined`), so saved data and the #20 warning bar never appear. Install them with npm and serve them from the noticeboard's own server, at versions fixed by `package-lock.json`.

Trials on scratch copies, in Chrome with outside sites blocked, reproduced that error on the current page. With the setup below, the clock, styles, font and warning bar all worked. The trial had no OSM data, so the cards still need testing.

## Steps

1. **Install the packages.** From the repo root:
   ```
   npm install bootstrap@5.3.3 knockout@3.5.1 @fontsource/nunito-sans@5.3.0
   ```
   - Neil has approved these packages, including the unused `@popperjs/core`.
   - The lockfile must gain exactly four packages: those three and `@popperjs/core` 2.11.8, which Bootstrap requires. If any other package's version changes, stop and ask the planning session.
   - All four are over 30 days old and none has an install script. The trial's `npm audit` found 0 vulnerabilities.
   - Don't change `.npmrc`, and don't use `--force` or `npm audit fix`.
2. **Create `vendorAssets.js`** in the repo root:
   ```js
   import express from 'express';
   import path from 'path';
   import { fileURLToPath } from 'url';

   const packages = path.join(path.dirname(fileURLToPath(import.meta.url)), 'node_modules');

   // Only the folders the board needs, so the rest of node_modules isn't served
   export const vendorAssets = express.Router();
   vendorAssets.use('/bootstrap', express.static(path.join(packages, 'bootstrap', 'dist', 'css')));
   vendorAssets.use('/knockout', express.static(path.join(packages, 'knockout', 'build', 'output')));
   vendorAssets.use('/luxon', express.static(path.join(packages, 'luxon', 'build', 'global')));
   vendorAssets.use('/nunito-sans', express.static(path.join(packages, '@fontsource', 'nunito-sans')));
   ```
3. **`app.js`**: after line 13 (the `requireAdmin` import), add `import { vendorAssets } from './vendorAssets.js';`. After `app.use(express.static(path.join(__dirname, 'public')));` (`app.js:71` before this change), add `app.use('/vendor', vendorAssets);`.
4. **`public/index.html`, replace lines 8-16** (from the Bootstrap `<link>` to the Google Fonts `<link>`) with:
   ```html
   <link href="vendor/bootstrap/bootstrap.min.css" rel="stylesheet">
   <link href="vendor/nunito-sans/400.css" rel="stylesheet">
   <link href="vendor/nunito-sans/700.css" rel="stylesheet">
   <script src="vendor/luxon/luxon.min.js"></script>
   <script src="vendor/knockout/knockout-latest.js"></script>
   ```
   Don't add `defer` or `async` to the scripts: they must run before `index.js`.
5. **Create `tests/vendorAssets.test.js`.** Don't import `app.js`, because that starts the real server. Follow the `serve` helper in `tests/adminAccess.test.js:13`: start an Express app on port 0 with `express.static` for `public/` and `vendorAssets` at `/vendor`, and close it afterwards. Test that:
   - no `<script src>`, `<link href>` or `<img src>` in `public/index.html` starts with `http:`, `https:` or `//`;
   - every `<script src>` and `<link href>` in it returns 200;
   - every `url(...)` in the two font stylesheets, resolved against the stylesheet's address, returns 200;
   - `/vendor/express/package.json` returns 404.
6. **`README.md`**: before "The diagnostics page", add a short section, "Working without an internet connection". Say that the board's code, styles and font are npm packages served by the noticeboard itself, so it can start offline and show saved data. Badge images still come from OSM, and the badge's name is shown if one can't be loaded.

## Decisions and rejected alternatives

- **npm packages, not files copied into the repo** (Neil's decision). `npm audit` covers them, the lockfile checks their integrity, and they update in the usual way.
- **`@popperjs/core` is accepted as an unused extra** (Neil's decision). Bootstrap lists it as a required peer. Don't try to exclude it, and don't serve it.
- **Drop Bootstrap's JavaScript.** Nothing uses it: there are no `data-bs-*` attributes or `bootstrap.` calls.
- **Same Bootstrap and Knockout versions as now.** Upgrading is separate work.
- **Font 5.3.0, not 5.3.1**, which is less than 30 days old. The font's Open Font License allows this use.
- **Four named folders, not all of `node_modules`,** so that server packages aren't exposed.
- **A separate `vendorAssets.js`, not routes written in `app.js`,** so that tests can use the real routes without starting the server. No wider restructuring is needed.

## Edge cases and gotchas

- The server and browser now use the same Luxon version, 3.7.2. Until now the browser used whatever was newest.
- The board may stay blank for several seconds before saved data appears. That is #36, so don't fix it here.
- #25 (removing unneeded packages) is separate. The `node-domexception` deprecation warning during install is already there today.
- `scripts/update.sh` needs no change: it already runs `npm ci`.
- Nothing in the code, tests, README or commit message may mention this plan. `#35` is fine.

## Verification

### Automated

Run `npm test` and `npm audit`. All tests pass, and there are 0 vulnerabilities.

### Browser tests, run by the implementing session

If port 3000 is in use, ask the user to stop that server. Don't stop it yourself. Stop only servers you started.

1. **Normal load.** Run `node app.js` and open `http://localhost:3000/`. The cards, layout, clock and font look right, and there are no console errors. In the network requests, only badge images (`oymcdn.co.uk`) come from another host. This also fills the cache.
2. **Settings.** The settings dialog opens, saves and closes.
3. **Offline start.** Stop the server. In PowerShell, from the repo root, make the saved responses 3 hours old: `Get-ChildItem cache\*.json | ForEach-Object { $_.LastWriteTime = (Get-Date).AddHours(-3) }`. Save this as `block-osm.mjs` in your scratch directory, **not in the repo**:
   ```js
   import dns from 'node:dns';
   const lookup = dns.lookup;
   dns.lookup = (host, ...args) => host.includes('onlinescoutmanager')
       ? process.nextTick(args.at(-1), Object.assign(new Error('blocked for testing'), { code: 'ENOTFOUND' }))
       : lookup(host, ...args);
   ```
   Start the server with `node --import file:///<path to>/block-osm.mjs app.js`. Then run `C:\Program Files\Google\Chrome\Application\chrome.exe` with an empty profile and every outside site blocked:
   ```
   chrome.exe --headless=new --disable-gpu --user-data-dir=<new empty scratch dir> --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE localhost" --window-size=1920,1080 --timeout=30000 --enable-logging=stderr --screenshot=<absolute path>.png http://localhost:3000/
   ```
   Don't use `--virtual-time-budget`: no screenshot was produced when the trial used it. The screenshot shows the programme, clock, layout, font and gold warning bar. Badges may show as named circles. The log has no `luxon` or `ko` errors.

Stop the server you started when finished. The saved responses refresh themselves the next time the app runs normally.

### Commit and deployment

Report the results, then stop for Neil's manual check. Commit only when Neil says to, using the **git-commit** skill.

On the Pi, by a person: run `scripts/update.sh` while online and reload the kiosk page. Then disconnect the network and reboot. The board should show the saved programme and the warning bar. Then close #35. Until that check is done, the `Plans/WIP.md` entry stays as `Blocked`, like the other issues waiting for the Pi.
