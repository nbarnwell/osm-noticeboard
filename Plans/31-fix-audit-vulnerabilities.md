# Fix the vulnerabilities reported by npm audit (GitHub #31)

## Goal

On 22 December 2026 `npm audit` reported 12 vulnerabilities (1 critical, 7 high, 4 moderate). Updating `package-lock.json` within the current major versions fixes all of them. No source code changes.

## Before starting

- Get the user's explicit go-ahead for this plan. The install-dependencies skill requires it before `npm audit fix`, and the user approving this plan covers the versions listed below, not others.
- `npm -v` must be 11.10 or later (11.19.1 is pinned), or npm ignores `min-release-age` in `.npmrc`.
- `git status` should show nothing except files under `Plans/`. If anything else has changed, stop and ask.

## Steps

### 1. Record what the token request body looks like now

`OsmClient.js:253` builds the OSM token request with `qs`, and no test checks the encoded result. Run this and keep the output:

```
node -e "import('qs').then(({default: qs}) => console.log(qs.stringify({grant_type:'client_credentials',client_id:'a b',client_secret:'c&d+e',scope:'section:programme:read section:event:read'})))"
```

### 2. Update the lockfile

Run `npm audit fix` in the repo root. Never add `--force`, and don't change `.npmrc`.

Only `package-lock.json` should change (and `node_modules`, which isn't committed). If `package.json` changes, stop and report it.

### 3. Compare the lockfile with the approved versions

Check `git diff package-lock.json` against this table. Every version was at least 30 days old on 22 December 2026, and none has an install script.

| Package | From | To | Published |
| --- | --- | --- | --- |
| axios | 1.13.4 | 1.21.1 | 2026-11-09 |
| body-parser | 1.20.4 | 1.20.9 | 2026-10-22 |
| brace-expansion | 1.1.12 | 1.1.22 | 2026-11-11 |
| es-object-atoms | 1.1.1 | 1.1.2 | 2026-05-22 |
| express | 4.22.1 | 4.22.3 | 2026-09-14 |
| follow-redirects | 1.15.11 | 1.16.3 | 2026-11-08 |
| form-data | 4.0.5 | 4.0.6 | 2026-06-12 |
| hasown | 2.0.2 | 2.0.4 | 2026-05-28 |
| minimatch | 3.1.2 | 3.1.5 | 2026-02-25 |
| object-inspect | 1.13.4 | 1.14.0 | 2026-11-18 |
| path-to-regexp | 0.1.12 | 0.1.13 | 2026-03-26 |
| picomatch | 2.3.1 | 2.3.2 | 2026-03-23 |
| proxy-addr | 2.0.7 | 2.0.8 | 2026-09-15 |
| proxy-from-env | 1.1.0 | 2.1.0 | 2026-03-14 |
| qs | 6.14.1 | 6.16.2 | 2026-10-27 |
| semver | 7.7.4 | 7.8.6 | 2026-11-02 |
| side-channel | 1.1.0 | 1.1.1 | 2026-06-08 |
| side-channel-list | 1.0.0 | 1.0.1 | 2026-04-08 |
| agent-base (new, for axios) | | 6.0.2 | 2020-10-23 |
| https-proxy-agent (new, for axios) | | 5.0.1 | 2022-04-14 |
| debug (new, nested under the two above) | | 4.4.3 | 2025-09-13 |
| ms (new, nested under the two above) | | 2.1.3 | 2020-12-08 |

If any package or version differs, stop and report the differences with their publish dates (`npm view <package> time --json`). Newer versions may pass the 30-day limit after this plan was written, so a difference isn't necessarily wrong, but it hasn't been approved.

### 4. Record the work

Set the #31 entry in `Plans/WIP.md` to `Awaiting verification` when the automated checks below pass.

## Decisions and rejected alternatives

- **Fix all 12 together, not just the critical one.** They are one lockfile change with one round of testing. The user agreed to this split.
- **`axios` is updated, not removed.** Nothing imports it, but removing unneeded packages is #25. The packages marked "new, for axios" go when it does.
- **`package.json` ranges stay as they are.** They already allow the fixed versions, and `npm ci` installs what the lockfile says.
- **No Express 5.** That is #32.
- **`qs` stays at 6.16.2, not 6.17.x.** Express 4.22.3 needs `~6.16.0`, and one shared copy satisfies both.
- **No new test for the token request body.** The before-and-after comparison covers this update.

## Gotchas

- The critical advisory (`proxy-addr`, GHSA-jqcg-44mw-7w3h) only affects apps that set certain `trust proxy` values. This app never sets one, so don't describe the change as fixing an exploitable hole.
- `proxy-from-env` moves up a major version, but only `axios` uses it.
- The Pi runs Node 22.15.0. None of the updated packages declares a minimum Node version above 10.

## Verification

Automated:

1. `npm audit` reports 0 vulnerabilities. If it lists something new, report it and don't fix it.
2. `npm ci` succeeds from the new lockfile. If the board is running locally from this folder, ask the user to stop it first.
3. `npm test` passes (58 tests when this was written).
4. The command from step 1 prints exactly the same output as before.

Manual, by the user before committing:

1. Start the board with `npm run start` and check that it loads with sessions, events and a background.
2. Open `/?now=2026-12-01T19:00:00` and check that the board follows that date. This exercises query parsing, which uses `qs`.
3. Open `/diag.html` and check that it loads. Don't press its buttons: they delete the token, API state or cache.
4. If convenient, check that a new token can be fetched from OSM, as that request uses `qs`. This needs the saved token to be deleted, so it is the user's choice.

After pushing, on the Pi: run `~/osm-noticeboard/scripts/update.sh` and check that the board starts and shows events. The user isn't at the Pi at the moment. This can be done on the same visit as the check for #21, and #31 stays open until then.

Use `Refs #31` in the commit message, not `Fixes`, so that pushing doesn't close the issue before the Pi check.
