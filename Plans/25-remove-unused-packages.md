# Remove packages we don't need (GitHub #25)

## Goal

Leave fewer third-party packages to keep secure, and clear the last `npm ci` deprecation warning (`node-domexception`, brought in by `node-fetch`). The board should behave exactly as it does now.

## What approving this covers

- Removing `node-fetch`, `axios` and `cookie-parser`, and the packages only they use.
- `nodemon` stays at 3.1.11 (changed on 2026-12-23, see Decisions).
- Installing Node 22.15.0 with `nvm` on the development machine, for testing only. It isn't installed now, and the Pi uses it.

## Steps

1. **`OsmClient.js:5`**: delete the `node-fetch` import. The default at line 56, `fetch: fetchImpl = fetch`, then means the built-in one.
2. **`OsmClient.js`**: keep the reason for a failure in error messages. Built-in `fetch` only says "fetch failed" or "terminated", and puts the reason in `error.cause`. Add this above the class:

   ```js
   // Built-in fetch only says "fetch failed", and puts the reason in the cause
   function describeError(error) {
       const reason = error.cause?.message || error.cause?.code;
       return reason ? `${error.message}: ${reason}` : error.message;
   }
   ```

   Use `describeError(error)` instead of `error.message` at lines 205, 255 and 346. Leave line 217, which isn't a network error.
3. **`OsmClient.js:384-385`**: shorten the comment to "If no body provided, read it (for error responses)". Its `node-fetch` warning no longer applies. Don't change the code below it.
4. **`tests/support/osmFakes.js:4`**: delete the `node-fetch` import, so `Response` is the built-in one.
5. **`app.js:4` and `app.js:75`**: delete the `cookie-parser` import and `app.use(cookieParser())`. Nothing reads a cookie.
6. **Add `tests/osmClient.network.test.js`**, using the real built-in `fetch` against a local `http` server on `127.0.0.1`, port 0. Use `setup(t, { fetch: undefined, ... })` so that the client uses its default, then set `client.osmRoot` to the local address. Close the server and its connections in `t.after`. Test that:
   - a JSON response is returned, and the server received the `Authorization: Bearer token-1` header
   - a server that never answers gives a retryable `OsmRequestError` (`requestTimeoutMs: 100`)
   - a server that sends headers and part of the body, then stalls, gives the same
   - a connection cut part-way through the body gives the same
   - a refused connection (close the server first, then use its port) gives the same, with `ECONNREFUSED` in the message
   - a 500 with a 500,000-character body saves the shortened body in `state.apiState.LastResponseBody`
7. **Packages**, once the code no longer imports them. Stop any board running from this folder first (ask the user if you didn't start it).
   - `npm uninstall axios cookie-parser node-fetch`
   - Never use `--force`, delete the lockfile or change `.npmrc`.
   - If `nodemon` 3.1.14 is already installed, first run `git restore package.json package-lock.json`, then the `npm uninstall` above, then `npm ci`. Those two files hold no other changes worth keeping.
8. **Check `git diff package.json package-lock.json`**. It should show only removals, with no version changes. `nodemon` stays at `^3.1.7` in `package.json` and 3.1.11 in the lockfile, with `minimatch` 3.1.5. `cookie`, `cookie-signature`, `mime-types` and `qs` stay, as Express or the app uses them. If anything else changes, stop and message plan-osm.

## Decisions

- **No wrapper around `fetch`.** `OsmClient` already accepts one as an option, which is all the tests need.
- **`qs` stays.** The token request uses it, and Express needs it anyway.
- **`nodemon` isn't updated, although #25 asks for it.** 3.1.12 and later need `minimatch` 10, which has two moderate vulnerabilities (GHSA-g3hv-75wg-m249 and GHSA-c859-jr93-m5j4). 3.1.11 uses `minimatch` 3.1.5, which `npm audit` accepts. Overriding `minimatch` to 11 was rejected, as it's outside the range `nodemon` supports. Look again when a `nodemon` release needs a fixed `minimatch`.
- **Left alone:** Express 5 (#32), newer `bootstrap`, `knockout` and `qs`, the unused `repl` import in `app.js`, and the duplicate `nodemon` settings.

## Things to know

- Both versions of `fetch` were compared on Node 24 against a local server. Timeouts, cut connections, refused connections and large error bodies all fail or succeed in the same cases. Only the error names and messages differ, and no code checks those names.
- Timeouts are now `TimeoutError` instead of `AbortError`.
- Requests now identify themselves as `node` instead of `node-fetch`, and add `accept-language` and `sec-fetch-mode` headers. OSM is unlikely to mind, but **this hasn't been tried against OSM**, so the live check below matters.
- Ports such as 1 are refused by built-in `fetch` as a "bad port", so don't use one for the refused connection test.

## Automated checks (impl-osm)

1. `npm test` passes: the 158 existing tests plus the new ones.
2. `nvm install 22.15.0`, but don't run `nvm use`, which changes Node for the whole machine. Run the tests with `& "$env:LOCALAPPDATA\nvm\v22.15.0\node.exe" --test tests/*.js`.
3. `npm ci` shows no deprecation warnings, and `npm audit` reports 0 vulnerabilities.
4. `git grep -nE "node-fetch|axios|cookie-parser" -- ':!Plans'` finds nothing.

## Browser checks (impl-osm)

1. Run `npm run start`. If the OSM settings aren't in the environment, stop and ask the user to start it. Don't read or print the credentials.
2. Open `http://localhost:3000/`. Check the section names, programme, events and background, with no warning bar and no console errors.
3. Check the server log for a live request to OSM that worked: a `#fetchAndCache` line with no "Unable to fetch" after it. Saved data is used for 15 minutes, so wait and reload if needed. Don't clear the cache.
4. Open `/diag.html` and check that it asks for a password. Don't sign in or use its buttons.
5. If OSM refuses any request, stop and message plan-osm. Don't keep retrying, as OSM can block the app.

## Finishing

- Set #25 in `Plans/WIP.md` to `Awaiting verification`, message plan-osm with the results, and ask the user to check the board. Commit only after they say so, with `Refs #25`, not `Fixes`.
- On the next visit to the Pi, `scripts/update.sh` should show no deprecation warnings and the board should load. Close #25 after that.
