# Split app.js into route files (#3)

**Goal:** `app.js` mixes server start-up, every route, background and version file handling, and cache clearing in 218 lines, and nothing in it can be tested because importing it starts the server. Split it by area and make the assembled app testable, so that later work (#26, #29, #32) is easier. **No behaviour changes:** every URL, status, body, header, log line and environment variable stays the same.

## Target files

New files are in the repo root unless a folder is shown. Line numbers refer to `app.js` as it is at commit `c0ff6eb`.

| File | Contents |
|---|---|
| `app.js` | Reads `process.env`, calls `createApp`, listens on 3000. Nothing else |
| `createApp.js` | Middleware and router order |
| `routes/osm.js` | The five routes that use OSM data |
| `routes/board.js` | `/version` and `/background` |
| `routes/diagnostics.js` | The four diagnostics routes |
| `asyncHandler.js` | Lines 91-93, exported |
| `backgrounds.js` | Lines 26-61 |
| `version.js` | Lines 95-107 |
| `cacheFiles.js` | The file deletion from lines 195-210 |

## Steps

Use 4-space indents, single quotes and named exports, as the other modules do.

1. **Before changing anything**, record the current responses (see Check 2).
2. **`asyncHandler.js`**: `export const asyncHandler = ...`, moved unchanged.
3. **`backgrounds.js`**: move the constants, `listBackgroundFiles` and `getBackgroundCandidates`. Export only `getBackgroundCandidates(externalDir)`, which takes the folder as a parameter instead of reading `process.env`. The default folder is still `public/images/backgrounds`, found relative to the module.
4. **`version.js`**: export `getVersion()`, moved unchanged. `.version` is in the repo root.
5. **`cacheFiles.js`**: export `clearCacheFiles(cacheDir)`, which deletes the `.json` files directly inside the folder, returns how many it deleted, and returns 0 if the folder doesn't exist. Keep the comment about not deleting the database files.
6. **`routes/osm.js`**: export `osmRoutes({ createQueries })`, which returns an `express.Router()`. Move the handlers from lines 119-168 as they are, in the same order, with these changes only:
   - Paths lose their `/api` prefix: `/termsRaw`, `/terms`, `/evenings`, `/sections/:id`, `/sections/:sectionId/terms/:termId/events`.
   - `new Queries()` becomes `createQueries()`, still called once per request.
7. **`routes/board.js`**: export `boardRoutes({ backgroundImagesDir })` with `/version` and `/background`, from lines 109-117.
8. **`routes/diagnostics.js`**: export `diagnosticsRoutes({ state, cacheDir })` with `GET /`, `POST /reset-api-state`, `POST /delete-token` and `POST /clear-cache`, from lines 170-213. Call `state.getToken()`, `state.getApiState()`, `state.clearApiState()` and `state.clearToken()`. Clearing the cache calls `clearCacheFiles(cacheDir)` and sends its result as `filesDeleted`.
9. **`createApp.js`**:

   ```js
   const root = path.dirname(fileURLToPath(import.meta.url));

   export function createApp({
       adminUsername,
       adminPassword,
       backgroundImagesDir,
       createQueries = () => new Queries(),
       state = appState,
       cacheDir = path.join(root, 'cache')
   } = {}) {
       const app = express();

       // the backgroundImagesDir block from lines 63-70, with its two log messages
       app.use(express.static(path.join(root, 'public')));
       app.use('/vendor', vendorAssets);

       const adminOnly = requireAdmin({ username: adminUsername, password: adminPassword });
       // the missing-credentials warning from lines 80-82, testing the two parameters

       // Kept outside public/ so that express.static can't serve it without the check
       app.get('/diag.html', adminOnly, /* sendFile, as lines 85-87 */);
       app.use('/api/diagnostics', adminOnly, diagnosticsRoutes({ state, cacheDir }));

       app.use('/api', boardRoutes({ backgroundImagesDir }));
       app.use('/api', osmRoutes({ createQueries }));

       app.use(handleError);
       return app;
   }
   ```

   Import the state with `import * as appState from './appState.js'`, as `OsmClient.js` does.
10. **`app.js`**: replace the contents with a call to `createApp`, passing `ADMIN_USERNAME`, `ADMIN_PASSWORD` and `BACKGROUND_IMAGES_DIR` from `process.env`, then the existing `listen` call and its log line. This drops the unused `osmClientId`, `osmClientSecret`, `clearAllState` import and `repl` import. `OsmClient.js` reads the OSM settings itself.
11. Add the tests below.

## Tests

Put them directly in `tests/`, because `npm test` only runs `tests/*.js`. Follow the `serve(t)` pattern in `tests/adminAccess.test.js:13`: port 0, mocked console, server closed in `t.after`. Use fakes for `createQueries` and `state`, and a temporary folder for `cacheDir`. **Never let a test use the real `cache/` folder or token.**

**`tests/createApp.test.js`**
- `/api/diagnostics` and `/diag.html` give 401 without credentials and 200 with them.
- Each of the three diagnostics POSTs gives 401 without credentials and doesn't call the fake state or delete a file. With them, it does its job and returns the same message as now.
- `/api/diagnostics` returns only the first 5 characters of the token, and `token: null` when there isn't one.
- With no admin credentials set, `/diag.html` gives 503 and `/api/version` still gives 200.
- `/api/terms` returns the fake's terms, and `/api/termsRaw` the raw ones.
- `/api/sections/:id` gives 200 for a known section, and 404 with `Section 1 not found` for an unknown one.
- `/api/evenings` gives 200 with `[]` when there are no terms, sends `OSM-Data-As-Of` when the fake has a `staleSince`, and gives 400 for `?now=rubbish`.
- The events route returns an event inside the date range and leaves out one before `?now=`.
- A query that rejects gives a 500 with `{ error: 'Internal Server Error' }`. This proves that `asyncHandler` and the error handler are connected.
- `createQueries` is called once for each request.
- With `backgroundImagesDir` set to a temporary folder holding one image, `/api/background` returns its `/images/backgrounds/external/...` address, and that address gives 200.

**`tests/backgrounds.test.js`**: external images win; an empty, missing or undefined folder falls back to the default images; other file types and subfolders are ignored; names with spaces are encoded.

**`tests/cacheFiles.test.js`**: deletes only `.json` files, leaves `token.db` and subfolders, returns the count, and returns 0 for a missing folder.

## Decisions
- **No separate controllers folder**, although the issue title mentions one. The logic is already in `evenings.js`, `sections.js` and `upcomingEvents.js`, so most handlers are only a few lines. A controller layer would add files that just pass calls along.
- **Group routes by area**, not one file per route.
- **`createApp` is separate from `app.js`** so tests can build the app without opening port 3000. `app.js` stays the entry point because the Pi's service, `nodemon.json` and `package.json` all run it.
- **Pass dependencies as parameters with defaults**, as `OsmClient` does, instead of using a mocking package.
- **Leave the existing root modules where they are.** Moving them would touch most imports and tests for little gain.
- **Don't fix other things found on the way.** Report them instead. No new packages.

## Watch out for
- **Order matters.** `adminOnly` must come before the diagnostics router, the external backgrounds before `public/`, and `handleError` last.
- `sendOsmData` must be called after the last query, or stale data isn't reported.
- An unknown term ID on the events route currently gives a 500, because `term` is undefined. Keep that.
- `getTerms(sectionId)` ignores its argument. Keep the call and the comment above it.
- `appState.js` finds its database from the working directory, while the cache folder is found from the code's location. Don't change either.
- Files in `routes/` are one level down, so use `../` imports. Work out file paths only in root modules.
- README needs no change: it doesn't describe the code layout, and the service still runs `app.js`.

## Checks
1. `npm test` passes, including the 164 existing tests with no edits to them.
2. **Compare before and after.** Run the old and new versions within 15 minutes of each other, so both use the same saved data. If port 3000 is already in use, ask the user; don't stop a process you didn't start. Save the status, body and `Cache-Control`, `Content-Type` and `OSM-Data-As-Of` headers of each response to the session's scratchpad, never the repo, because they hold OSM data. They should match, apart from `OSM-Data-As-Of` if the saved data was refreshed in between:
   - `/`, `/vendor/luxon/luxon.min.js`, `/api/version`, `/api/background` (the address is picked at random if there are several images)
   - `/api/terms`, `/api/termsRaw`
   - `/api/evenings?now=2026-12-10T19:00:00` and `/api/evenings?now=rubbish` (400)
   - `/api/sections/8757` and `/api/sections/1` (404)
   - `/api/sections/8757/terms/941224/events?now=2026-12-10T19:00:00`
   - `/diag.html`, `/api/diagnostics` and a POST to `/api/diagnostics/clear-cache`, all without credentials (401, or 503 if none are set)
   - `/api/nothing` (404)

   Delete the saved responses afterwards.
3. In the browser, the board loads with the programme, names, events, background and version, and the console has no errors.
4. The user signs in to `/diag.html` and checks that the token and API state show. Never handle their password. Don't click Reset API State, Delete OSM Token or Clear Cache: they change real data and open dialogs that block browser automation. The tests cover them.

## Finishing
- impl-osm reports the changes and results to plan-osm, then stops for the user to check. Commit with the git-commit skill, referencing #3, only once the user says so.
- After it's pushed, it needs the same check on the Pi as the other open work: run `scripts/update.sh`, then check that the board and `/diag.html` load.
