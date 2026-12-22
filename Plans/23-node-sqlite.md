# Replace the sqlite3 package with Node's built-in SQLite (GitHub #23)

## Goal

Store the token and API state with Node's built-in `node:sqlite`, and remove the `sqlite` and `sqlite3` packages. `sqlite3` is archived, needs an install script with an unchecked download, and is compiled from source on the live 32-bit Raspberry Pi. Removing it lets #21 block all install scripts and clears most of #25's deprecation warnings.

Behaviour must not change, and an existing `cache/token.db` must keep working.

## Constraints

- The live Pi runs Node 22.15.0 on `armv7l`, and can't move to Node 24 on its 32-bit OS. Everything must work on Node 22.15.0. The development machine has 24.12.0.
- Only `appState.js` uses the packages. `app.js:8` and `OsmClient.js:7` import its functions, which must keep their names, stay `async` and return the same values.

## Steps

### 1. Add tests first, against the current `sqlite3` code

Extend `tests/appState.test.js`. `appState.js` fixes its database path from `process.cwd()` on import and is a singleton, so all tests in one file share one database. Move the existing temporary directory setup into file-level `before`/`after` hooks, and clear state between tests. Keep the existing `clearTokenIfMatches` test. Add:

1. `getToken` and `getApiState` return `null` (strictly, not `undefined`) when nothing is saved.
2. A full API state round-trips: dates come back as equal `Date`s, `TooManyRequests` and `Blocked` as booleans (cover both true and false), and `LastResponseBody` as text.
3. Missing rate limit headers: save `NaN` for `RateLimitLimit`, `RateLimitRemaining` and `RateLimitReset` with `LastResponseBody: null`. All four come back as `null`.
4. Saving twice keeps only the latest token and state.
5. `clearToken` and `clearApiState` each clear only their own table; `clearAllState` clears both.

Add `tests/appState.migration.test.js`, a separate file so that it gets its own process and database. Before importing `appState.js`, use `DatabaseSync` from `node:sqlite` to create `cache/token.db` in the temporary directory with the old schema (`appState.js:34-50` without `LastResponseBody`), containing a token and an API state row, then close it. Check that the token and state are readable, `LastResponseBody` is `null`, and a new state with a `LastResponseBody` can be saved and read.

Run `npm test`. The new tests should pass with `sqlite3` still in place, which proves they describe today's behaviour.

### 2. Switch `appState.js` to `node:sqlite`

- Replace the imports on lines 5-6 with `import { DatabaseSync } from 'node:sqlite';` and update the comment on line 1.
- Rewrite `getDb` (lines 19-66) as a synchronous function returning the shared `DatabaseSync`. Remove `dbInitPromise`: with no `await` during opening, two callers can't overlap.
- Open the file, then run the same pragmas, `CREATE TABLE IF NOT EXISTS` statements and `ALTER TABLE` migration with `exec`. Keep the migration's `try/catch`, including its "duplicate column name" check.
- Assign the module-level `db` only once setup has finished. If setup throws, close the handle and rethrow.
- In the exported functions, replace `db.run(sql, ...args)` with `getDb().prepare(sql).run(...args)`, and `db.get(sql)` with `getDb().prepare(sql).get()`. Keep the existing `? 1 : 0` conversions and the explicit object mapping in `getToken` and `getApiState`.
- Keep `initTokenDb` and the others `async`. `OsmClient.js` calls `.catch()` on the result of `initTokenDb()`, so it must return a promise and report failures by rejecting.

### 3. Remove the packages: `package.json`, `package-lock.json`

Use the **install-dependencies** skill.

- Remove `sqlite` and `sqlite3` (`package.json:37-38`) and the whole `overrides` block. `npm explain tar` shows that `tar` is only needed by `sqlite3` and its `node-gyp`.
- Add `"engines": { "node": ">=22.15.0" }`.
- Update the lockfile with `npm install --ignore-scripts`. Its diff should only remove packages, apart from the root entry. If other packages change version, stop and find out why; updates belong to #25.
- Afterwards `fsevents` should be the only lockfile entry with `hasInstallScript`, and `npm ls tar sqlite sqlite3 node-gyp` should find nothing.

### 4. `scripts/update.sh:42-46`

Go back to `npm ci` and remove the comment about compiling. Commit 70eed2b changed it to `npm install` only to avoid recompiling `sqlite3`. `npm ci` installs exactly what the lockfile says.

Keep the `package-lock.json` exclusion at lines 25-28, because someone may still run `npm install` by hand on the Pi. Reword its comment only if it no longer reads correctly.

### 5. README

- Line 5: say Node 22.15 or later is needed.
- Lines 37-43: remove the slow compile note, the `ps` command and the paragraph about `cc1`.
- Line 45: keep the `npm ci` repair advice, without "This compiles `sqlite3` again."
- Line 72: remove `build-essential pkg-config`, which were only needed for compiling.
- Lines 75-77: `setup_lts.x` now selects Node 24, which has no official 32-bit ARM build. Add that a 32-bit OS needs `setup_22.x` instead.
- Line 106: remove the bracketed note about slow installs, and use `npm ci`.

## Decisions

- **Synchronous calls behind `async` functions.** The queries touch single rows in a tiny local file, so blocking is negligible and callers don't change. A worker thread or async wrapper would add complexity for nothing.
- **No repository or storage abstraction.** `appState.js` is already the one module that knows about SQLite, and `OsmClient` already takes its state by injection.
- **Statements are prepared on each call**, not cached. Calls are rare, and cached statements would complicate closing the database.
- **Failed setup is retried on the next call.** Today a failed open is remembered until restart. This follows from removing `dbInitPromise`, and is a small improvement.
- **Set the lock timeout with `PRAGMA busy_timeout`**, not the `DatabaseSync` `timeout` option, which isn't in the Node 22.15 documentation.
- **Leave the experimental warning alone.** Hiding it needs a flag in the systemd service or a `process.emitWarning` patch, and it is harmless.
- **Out of scope:** `.npmrc` and `ignore-scripts` (#21), and all other dependency changes (#25).

The user chose #23 as the next issue. They haven't separately reviewed these decisions; point out the return to `npm ci` when reporting back.

## Edge cases and gotchas

Checked on Node 24.12.0 with an in-memory database, but **not yet on 22.15.0**:

- `NaN` is stored as NULL, as with `sqlite3`. It would fail on a `NOT NULL` column, but the three rate limit columns allow NULL.
- `undefined` and booleans throw `ERR_INVALID_ARG_TYPE`. `OsmClient` already sends `null` for a missing `LastResponseBody`. `saveToken(undefined)` fails today through `NOT NULL` and will still fail, with a different message.
- `get()` returns `undefined` when there is no row, so keep the conversion to `null`.
- Rows have a null prototype, so `deepStrictEqual` against a plain object fails. The existing mapping to plain objects avoids this.
- A repeated `ALTER TABLE` still gives the message "duplicate column name: ...".

Also:

- On Windows the database must be closed before the temporary directory is deleted. `close()` is now synchronous; awaiting it still works.
- The database is in WAL mode. If you copy a real `token.db` for testing, stop the app and copy the `-wal` and `-shm` files too. It holds a live OSM token: keep it out of the repo and don't print its contents.
- On the first update, the Pi runs the old `update.sh`, which was read into memory before the reset, so it uses `npm install`. That is fine: it removes the old packages. `npm ci` applies from the next update.

## Verification

1. `npm test` passes on the development Node version. There were 34 tests before this change.
2. `npm test` passes on Node 22.15.0. It isn't installed on the development machine (nvm for Windows has only 24.12.0). Ask the user before getting it. Prefer the official portable zip from nodejs.org, with its checksum verified, unpacked in the session's scratchpad: `nvm use` would switch Node for every session on the machine.
3. Start the app locally with the existing `cache/token.db`. It starts without errors apart from the experimental warning, the board loads, and the diagnostics page shows the API state.
4. For the user, on the Pi, after the change is pushed: run `scripts/update.sh`. It finishes without compiling anything, `systemctl status osm-noticeboard` shows the service running, and the board loads using the existing `token.db`. Run it a second time to cover the `npm ci` version. A fresh clone and `npm ci` in another directory covers a new install.

The Pi check can only follow a push, so ask the user whether #23 should stay open until it passes. If so, use `#23` rather than `Fixes #23` in the commit message.
