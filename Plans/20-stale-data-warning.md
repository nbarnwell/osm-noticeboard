# Warn on the board when OSM data is out of date (GitHub #20)

## Goal

When Online Scout Manager (OSM) can't be reached, the board shows saved data as if it were fresh, or shows nothing, and never says why. Add a gold bar under the header and above the cards that says the board isn't getting updates, and when its information was last correct. Keep showing saved data however old it is, because the programme doesn't change much (user's decision).

## Required behaviour

| State | Bar text | Cards |
|---|---|---|
| All data fresh, or saved less than 15 minutes ago | No bar | As now |
| Some or all of the data is saved data that couldn't be refreshed | "Correct as of" text, with the time of the **oldest** saved response used | As now, from the saved data |
| As above, but the saved data has no current or next session | "No programme" text | None. Don't show the "Keep an eye open..." card |
| A refresh fails completely after an earlier load worked | "Correct as of" text | Unchanged |
| The first load fails completely | "No programme" text | None |
| Any later load gets fresh data | The bar goes away without a page reload | As now |

Exact wording, with example times:

- **Correct as of:** `The noticeboard can't get updates from Online Scout Manager at the moment. This information was correct as of 18:45 on Tuesday 22 December 2026.`
- **No programme:** `The noticeboard can't get the programme from Online Scout Manager at the moment. It will try again at 19:15.`

The bar appears on the first load that is affected. There is no waiting period.

## Steps

### 1. `OsmClient.js`: remember the oldest saved data used

Add a private field beside the others (line 33), and a getter after the constructor:

```js
#staleSince = null;
```

```js
// When the oldest out-of-date response returned by this client was saved, or null if there were none
get staleSince() {
    return this.#staleSince;
}
```

In `#readStaleCache`, also return the time the file was saved:

```js
return { data, savedAt: stats.mtime, ageMinutes: Math.round((this.#now() - stats.mtimeMs) / 60_000) };
```

In `#fetchAndCache`, just before `return stale.data;`:

```js
if (this.#staleSince === null || stale.savedAt < this.#staleSince) {
    this.#staleSince = stale.savedAt;
}
```

Don't set it in `#fetchWithCache`: a file less than 15 minutes old is not stale.

### 2. `Queries.js`: expose it

After the constructor:

```js
get staleSince() {
    return this.osmClient.staleSince;
}
```

### 3. New file `osmResponse.js`, beside `errorHandler.js`

```js
// Sends data that came from OSM, with a header saying how old it is if any of it is out of date.
// Call it after the last query, or data loaded later won't be counted.
export function sendOsmData(res, queries, data) {
    // Without this, a 304 can make the browser reuse an old response along with its old header
    res.set('Cache-Control', 'no-store');

    if (queries.staleSince) {
        res.set('OSM-Data-As-Of', queries.staleSince.toISOString());
    }

    res.json(data);
}
```

### 4. `app.js`: use it in the three routes the board loads

Import `sendOsmData` beside `handleError`. Leave every other route alone.

- **`/api/evenings`:** create the queries first with `const queries = new Queries();`, call `getEvenings(queries, now)`, and replace `res.json(evenings)` with `sendOsmData(res, queries, evenings)`.
- **`/api/sections/:id`:** replace `return res.json(section)` with `return sendOsmData(res, queries, section)`.
- **`/api/sections/:sectionId/terms/:termId/events`:** replace `return res.json(selectUpcomingEvents(...))` with `return sendOsmData(res, queries, selectUpcomingEvents(...))`, keeping the same arguments.

### 5. `public/IndexViewModel.js`: hold the warning

In the constructor:

```js
// The text of the warning bar, or null when there is nothing to warn about
this.dataWarning = ko.observable(null);
// When the information on the board was correct, or null when it has none
this.dataAsOf = null;
```

Add `setDataWarning(text)` and `setDataAsOf(time)` in the style of the other setters, with JSDoc comments. `dataAsOf` is a plain property (a luxon `DateTime` or null), because nothing is bound to it.

### 6. `public/index.js`

**a. `get` (line 12)** returns the header with the data. Replace `return response.json();` with:

```js
return { data: await response.json(), staleSince: response.headers.get('OSM-Data-As-Of') };
```

**b. Update all four callers of `get`:**

- `applyRandomBackground`: `const { url } = (await get('api/background')).data;`
- `fetchSessions`: `const { data: evenings, staleSince } = await get('api/evenings', { now: now.toISO() });`, and return `{ currentSession, nextSession, staleSince }`.
- `loadSessionData`, section: `const { data: section, staleSince: sectionStaleSince } = await get(...)`.
- `loadSessionData`, events: `const { data: events, staleSince: eventsStaleSince } = await get(...)`.

**c. New functions**, placed after `formatDate`:

```js
function nextQuarterHour(now) {
  return now.plus({ minutes: 15 - (now.minute % 15) }).startOf('minute');
}

// The server sends UTC ISO strings, which sort in date order
function oldest(times) {
  return times.filter(time => time !== null).sort()[0] ?? null;
}

/**
 * The text for the warning bar when the board can't get up-to-date information
 * @param {DateTime|null} dataAsOf - When the information shown was correct, or null if there is none
 */
function describeDataProblem(dataAsOf) {
  if (dataAsOf === null) {
    return "The noticeboard can't get the programme from Online Scout Manager at the moment. "
      + `It will try again at ${nextQuarterHour(DateTime.now()).toFormat('HH:mm')}.`;
  }

  return "The noticeboard can't get updates from Online Scout Manager at the moment. "
    + `This information was correct as of ${dataAsOf.toFormat("HH:mm 'on' cccc d MMMM yyyy", { locale: 'en-GB' })}.`;
}
```

In `scheduleNextRefresh`, use `const nextRefresh = nextQuarterHour(now);` in place of the existing calculation, and rename its later uses. The local variable can't keep the name `nextQuarterHour`, because it would hide the function.

**d. `loadSessionData`** takes a new last parameter, `sessionsStaleSince`. Declare `const staleTimes = [sessionsStaleSince];` at the top, and push `sectionStaleSince` and `eventsStaleSince` onto it after their requests. Replace the block at the end that updates the view model with:

```js
const staleSince = oldest(staleTimes);
const hasSession = currentSessionViewModel !== null || nextSessionViewModel !== null;

// Saved data with no sessions left tells people nothing, so don't call it correct
const dataAsOf = staleSince === null ? DateTime.now() : hasSession ? DateTime.fromISO(staleSince) : null;

// Now update the view model all at once (reduces flickering)
viewModel.setCurrentSession(currentSessionViewModel);
viewModel.setNextSession(nextSessionViewModel);
// Out-of-date data can't show that a new programme is on its way
viewModel.setShowNoNextSession(nextSessionViewModel === null && staleSince === null);
viewModel.setCurrentSection(sectionViewModel);
viewModel.setUpcomingEvents(eventlist);
viewModel.setDataAsOf(dataAsOf);
viewModel.setDataWarning(staleSince === null ? null : describeDataProblem(dataAsOf));
```

**e. `reloadData`:** take `staleSince` from `fetchSessions` and pass it as the last argument of `loadSessionData`. In the `catch`, after the existing log line, add:

```js
viewModel.setDataWarning(describeDataProblem(viewModel.dataAsOf));
```

Leave `setPageLoadTimestamp()` where it is.

### 7. `public/index.html`

CSS, after the `.container-fluid` rule:

```css
.data-warning {
    background-color: #FFC72C;
    color: #212529;
    padding: 0.75rem 1rem;
    margin-bottom: 1.5rem;
    border-radius: 0.375rem;
    font-size: 1.25rem;
    font-weight: bold;
    text-align: center;
}
```

HTML, as the first thing inside `<div class="container-fluid">`, before `<div class="row g-4">`:

```html
<!-- ko if: dataWarning -->
<div class="data-warning" role="status" data-bind="text: dataWarning"></div>
<!-- /ko -->
```

### 8. Tests

**`tests/osmClient.retry.test.js`**, using the existing `setup`:

1. `staleSince` is null after a fresh response, and after a cache file less than 15 minutes old is used.
2. After stale data is used, `staleSince` equals the cache file's modified time (`fs.statSync(cacheFile).mtime`).
3. With two stale files of different ages, `staleSince` is the older one, whichever is read first. `writeCache` only writes the `getTerms` file, so write a second one in `cacheDir` named `api.php_action=getSectionConfig.json` and read it with `getSectionConfig()`. Set the API state to `{ Blocked: true }` so that no replies are needed.

**New `tests/osmResponse.test.js`**, with a small fake `res` that records `set` and `json`:

1. Fresh data (`staleSince: null`): `Cache-Control: no-store`, no `OSM-Data-As-Of`, and the data is sent unchanged.
2. Stale data: `OSM-Data-As-Of` is the ISO time, and the data is sent unchanged.

**`tests/noticeboardStartup.test.js`:** the page now reads `response.headers`, so give the fake `reply` a third parameter, `headers = {}`, and return `headers: new Headers(headers)`. Add `staleSince: {}` to `page`, mapping a URL path to an ISO string, and send it as the `OSM-Data-As-Of` header for that path. Then test (the page loads at 19:10 on 14 January 2026):

1. Fresh load: `dataWarning()` is null.
2. Stale evenings: the exact "correct as of" text, and the sessions are still shown. Build the time with `new Date(2026, 0, 13, 18, 45).toISOString()`, so the test works in any time zone. The text must end `18:45 on Tuesday 13 January 2026.`
3. Different stale times on evenings, section and events: the oldest is shown. Repeat with the oldest on each of the three paths.
4. Only the events are stale: the bar shows.
5. First load fails: the exact "no programme" text, with `19:15`.
6. A fresh first load, then a failed refresh: "correct as of" `19:10 on Wednesday 14 January 2026`, and the session is still shown.
7. A stale first load, then a failed refresh: still the original stale time, not 19:10.
8. Stale data with no sessions (`page.evenings = []`): the "no programme" text, and `showNoNextSession()` is false.
9. The bar goes away when a refresh gets fresh data, both after a stale load and after a failed one.

### 9. `README.md`

In "When Online Scout Manager is unavailable", replace the last sentence ("If the board can't load its data when the page first opens...") with:

> When this happens, the board shows a gold bar under its header, giving the date and time its information was last correct. If it has nothing to show, the bar says when it will try again. It tries at every quarter hour, and the bar goes away once it gets fresh data. To find the cause, look in the service's log at around that time: `journalctl -u osm-noticeboard`.

## Decisions and rejected alternatives

- **A response header, not a wrapper around the JSON.** It leaves the response bodies alone, so `dev.html` and other users of the API don't change.
- **State on `OsmClient`, not extra return values.** Each request to the server makes its own `Queries` and `OsmClient`, so the client's lifetime is exactly one request. Passing ages through every query and `evenings.js` would touch far more code. If a client is ever shared between requests, this has to change.
- **One wording for every cause.** "Can't get updates" is true whether OSM is down, the noticeboard is rate limited or blocked, or its own server is down. The board is public, so the cause stays in the log.
- **No error code or log reference on screen.** The issue suggested one such as `OSM-RATE-LIMIT · 7F3K`. It needs an ID passed from the browser through every OSM call. The log already gives the cause with a time, so it isn't worth it yet.
- **No limit on age, and no waiting period.** See Goal. A brief fault clears itself at the next quarter hour.
- **The bar is in the page flow, not fixed.** The header is `position: fixed` and `.container-fluid` already leaves room for it, so the bar pushes the cards down and can't cover them at any overscan setting.

## Gotchas

- **`Cache-Control: no-store` is essential.** `/api/sections/:id` has the same URL and usually the same body every time. Express would answer 304, and the browser would reuse the stored response with its old `OSM-Data-As-Of` header, so the bar would never go away.
- `sendOsmData` must run after the route's last query.
- `cache/` also holds the app's database, so never delete the folder while testing.
- If the noticeboard's server is stopped, cards already on screen stay frozen, so a "Now" card can outlast its session. The bar tells people. This is accepted.
- `index.html` loads Knockout and luxon from the internet. If the Pi restarts with no internet connection, the page may not work at all, including the bar. This is a separate problem, so don't fix it here.

## Verification

### Automated

`npm test` passes, including the 105 tests that existed before.

### Browser tests, run by the implementing session

Create this file in your scratchpad directory, **not in the repo**, as `block-osm.mjs`. It makes OSM look unreachable to one server process:

```js
import dns from 'node:dns';
const lookup = dns.lookup;
dns.lookup = (host, ...args) => host.includes('onlinescoutmanager')
    ? process.nextTick(args.at(-1), Object.assign(new Error('blocked for testing'), { code: 'ENOTFOUND' }))
    : lookup(host, ...args);
```

If port 3000 is already in use, ask the user to stop that server. Don't stop it yourself. Stop only servers you started.

1. **Fresh data.** Run `node app.js` and open `http://localhost:3000/`. There is no bar, and the cards show. This also fills the cache.
2. **Stale data.** Stop the server. Make the saved responses 3 hours old, in PowerShell from the repo root: `Get-ChildItem cache\*.json | ForEach-Object { $_.LastWriteTime = (Get-Date).AddHours(-3) }`. Start the server with `node --import file:///<path to>/block-osm.mjs app.js` and reload. The gold bar shows the "correct as of" text with a time 3 hours ago, between the header and the cards. It covers nothing, and the same cards show as in test 1.
3. **Layout.** On the same page, take a screenshot at 1920x1080 and one at a narrow width (about 600px). The bar's text is readable and wraps without being cut off.
4. **Recovery.** Leave the page open. Stop the server, start it normally with `node app.js`, then click the "Loaded" time at the bottom right. The bar goes away without a page reload.
5. **Server stopped.** Leave the page open, stop the server, and click the "Loaded" time. The bar shows the "correct as of" text with the time of test 4, and the cards stay.
6. **Nothing to show.** Start the server with `block-osm.mjs` again and open `http://localhost:3000/?now=2025-10-01T18:00:00`. That term's programme isn't saved, so the load fails. The bar shows the "no programme" text with the next quarter hour, and there are no cards. The clock and background still show.

Stop the server you started when finished. The saved responses refresh themselves the next time the app runs normally.

### Commit and deployment

Don't commit until the user has checked the result and said so. Use `Refs #20` in the commit message, not `Fixes`, so that the issue stays open until the Pi has been checked.

On the Pi, run `~/osm-noticeboard/scripts/update.sh`, then reload the kiosk page or reboot. This joins the visit for #21, #24, #27, #31 and #33.
