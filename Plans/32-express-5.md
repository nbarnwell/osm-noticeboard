# Move to Express 5 (#32)

**On hold since 2026-12-23 (user's decision).** Express 5.3.0 is recent enough that new vulnerabilities could still be found in it. Before starting, check for newer releases and advisories, update the version and package details below, and get the user's approval.

## Goal

Move from Express 4.22.3 to 5.3.0 so the noticeboard stays on the main supported release line. Nothing is broken or vulnerable today, so the board must behave exactly as before. If something can't be kept the same, stop and ask rather than working around it.

## Risk assessment

**Overall: low, once steps 2 and 3 are done.** The app has 12 simple routes, no request body parsing, no templates, no cookies, no redirects and no wildcard paths, so most of the breaking changes don't apply.

Changes that do affect this app:

| Express 5 change | Effect here | Risk if ignored | Dealt with by |
|---|---|---|---|
| `app.listen` passes errors such as "port in use" to its callback instead of throwing | The callback in `app.js:20` ignores its argument, so it would log "Server is running". The daily `setInterval` would then keep the process alive without a server, and systemd's `Restart=always` would never restart it | **High**: blank board until someone restarts it by hand | Step 2 |
| `res.sendFile` returns 404 if any folder in an absolute path starts with a dot | `/diag.html` would be missing from a checkout under a hidden folder, such as `.claude/worktrees/`. The Pi's path (`/home/admin/osm-noticeboard`) is fine | Low | Step 3 |
| Rejected promises go to the error handler automatically | `asyncHandler` is no longer needed | None | Step 4 |
| `.js` files are sent as `text/javascript`, not `application/javascript` | Browsers treat them the same | None | Nothing to do |
| `req.query` is read-only and uses a simpler parser | Only `req.query.now` is read, in `nowParameter.js:5` | None | Nothing to do |
| `express.static` ignores hidden folders | There are none in `public/`, and only files directly inside the custom backgrounds folder are listed | None | Nothing to do |
| `res.status` throws unless given a whole number from 100 to 999 | `errorHandler.js:15` limits the range, and the only statuses the app sets on errors are 403 and 404 | None | Nothing to do |
| Route path syntax is stricter | Every path is plain text or a simple `:name` | None | Nothing to do |

The `app.listen` and `res.status` behaviour, and the promise handling, were confirmed in the Express 5.3.0 and router 2.3.0 source. The rest comes from the migration guide. **Nothing has been run on Express 5 yet**, so the before-and-after comparison below is what proves it.

Remaining risks:

- **Several new package versions at once.** Express 5 replaces much of its dependency tree. The lockfile diff needs checking (step 1).
- **It adds to an untested batch.** On 2026-12-23, 15 other pieces of work were waiting for a check on the Pi. `scripts/update.sh` always takes the latest `origin/main`, so pushing this first would add it to that visit and make any fault harder to trace. See "Commit and push".

**Rollback:** revert the commit, push, and run `scripts/update.sh` on the Pi. No saved data or settings change format. Revert the whole commit, not only `package.json`: without `asyncHandler`, Express 4 doesn't catch async errors.

## Steps

### 0. Record how it behaves now

Before changing anything, do the "before" half of the comparison under Verification.

### 1. Update the package

Follow the install-dependencies skill. Express 5.3.0 was published on 2026-10-09, so it is past the 30-day limit.

1. Run `npm install express@5.3.0`. `package.json` should then have `"express": "^5.3.0"`. If the board is running from this folder, ask the user to stop it first.
2. Check the `package-lock.json` diff:
   - Only Express and packages beneath it changed. `bootstrap`, `knockout`, `luxon`, `nodemon`, `@fontsource/nunito-sans` and the direct `qs` (6.16.2) stay at their current versions.
   - Every new version is at least 30 days old (`npm view <package> time --json`). `.npmrc` enforces this with npm 11.10 or later, so check `npm -v` first.
   - No entry has `hasInstallScript`.
   - Packages new to the tree are expected to include `router`, `is-promise`, `once` and `wrappy`. List all the new ones for the user.
3. Run `npm audit`. If it reports anything, stop and tell the user. Don't run `npm audit fix`.

### 2. Stop if the server can't start

In `app.js:20`, give the `listen` callback an `error` parameter and throw it before logging:

```js
app.listen(port, error => {
    // Express passes startup errors here. Throwing ends the process, so systemd can restart it.
    if (error) throw error;
    console.log(/* unchanged */);
});
```

### 3. Send the diagnostics page from a root folder

In `createApp.js:46`, use:

```js
res.sendFile('diag.html', { root: path.join(root, 'admin') });
```

Only the part of the path after `root` is then checked for hidden folders. `adminOnly` stays on the route.

### 4. Remove `asyncHandler`

1. In `routes/osm.js` (lines 12, 18, 24, 37 and 49) and `routes/diagnostics.js` (lines 8, 22, 27 and 32), pass the async function directly to the route and remove the import.
2. Delete `asyncHandler.js`.
3. Leave the handler bodies, `readNow` and `handleError` as they are.

### 5. Tests

Existing tests should pass unedited. If one needs changing, stop and tell the user, because that means behaviour has changed.

Add one to `tests/createApp.test.js`: when `state.clearApiState` rejects, an authenticated `POST /api/diagnostics/reset-api-state` returns 500 with `{ error: 'Internal Server Error' }`. The existing "a failed query" test covers the same thing for `routes/osm.js`.

### 6. Docs

The README doesn't mention Express or `asyncHandler`, so it needs no change.

## Decisions and rejected alternatives

- **5.3.0, not 5.2.1.** It is the latest release, is past the 30-day limit and includes security fixes.
- **Remove `asyncHandler` in the same change.** Keeping it would be harmless, but it would duplicate what Express now does.
- **Throw on a listen error rather than calling `process.exit`.** It gives the same result as Express 4: a stack trace and a failed process.
- **No new module to make `app.js` testable.** It would be extra structure for one line, so that line is checked by hand.
- **No structural changes.** The app keeps its current layout of `createApp.js` and route files.

## Gotchas

- Don't press the buttons on `/diag.html` or call the diagnostics POST routes on a real server. They delete the token, API state or cache.
- `app.js` always uses port 3000 and deletes cache files over 30 days old when it starts. That is normal.
- `handleError` must keep all four parameters, or Express won't treat it as an error handler.

## Verification

### Automated

1. Run `npm test` on Node 24.22.3 and on 22.15.0, the Pi's version. Both are installed through `nvm`. There were 243 tests, all passing, when this was written. `nvm use` changes the version for the whole machine, so put it back to 24.22.3 afterwards.
2. **Before-and-after comparison.** With `ADMIN_USERNAME` and `ADMIN_PASSWORD` set to throwaway values, run `node app.js` and save the status, `Content-Type`, `Cache-Control` and body of each address below. None of them calls OSM.
   - `/`, `/index.js`, `/images/backgrounds/background.jpg`
   - every `/vendor/...` address in `public/index.html`
   - `/diag.html` and `/api/diagnostics`, each with and without the login
   - `/api/version`, `/api/background`
   - `/api/evenings?now=rubbish` (400)
   - `/api/sections/%E0` (400)
   - `/vendor/express/package.json`, `/nope` (404)

   Expected differences: `.js` files change to `text/javascript`. `/api/background` picks a photo at random, so its URL can differ. Report anything else. Don't put the output in the repo, as `/api/diagnostics` includes the start of the token.
3. **Port in use.** With one copy running, start a second with `node app.js`. It must exit by itself with `EADDRINUSE` and a non-zero exit code, and must not log "Server is running".

Stop only the servers you started.

### Manual, by the user before committing

1. Start the board with `npm run start`. Check that sessions, events, badges and a background appear.
2. Open `/?now=2026-12-01T19:00:00` and check that the board follows that date.
3. Open `/diag.html`, sign in and check that it shows the connection state.

### Commit and push

- Use `Refs #32`, not `Fixes`, so the issue stays open until the Pi check.
- Ask the user before pushing. The recommendation is to push only after the other Pi checks listed in `Plans/WIP.md` are done.

### On the Pi

Run `scripts/update.sh`, reload the kiosk page, check the board and `/diag.html` load, then close #32.
