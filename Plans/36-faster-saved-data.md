# Show saved data sooner when OSM can't be reached (GitHub #36)

## Goal

When Online Scout Manager (OSM) can't be reached as the page opens, the board stays blank while each request in turn fails and retries: over 8 seconds if OSM refuses connections, and potentially over 2 minutes if it hangs. Show the saved programme and the gold warning bar within about 7 seconds, even when OSM hangs. Keep recovering from a brief fault without showing the bar.

## Required behaviour

1. A request with a saved copy gets 3 seconds per try, not 10. It is still retried once, after 1 second. Worst case: 3 + 1 + 3 = 7 seconds.
2. A request with no saved copy still gets 10 seconds per try and one retry, unless there is an outage.
3. When a request fails after its retry with a network error, timeout, server error or unreadable response, that starts an **outage**, shared by every `OsmClient` in the server process.
4. During an outage, a request with a saved copy uses it at once, without calling OSM. It counts as stale, exactly as now, so the bar shows.
5. During an outage, a request with no saved copy gets one 3 second try and no retry.
6. An outage ends after 30 seconds, at the next quarter hour, or when any request succeeds, whichever is first.
7. Refusals (4xx, or `status: false`) and calls held back by the rate limit never start an outage.
8. A failure doesn't start an outage if another request succeeded while it was being tried. That means one item is broken, not OSM.

## Steps

### 0. Measure the "before" times first

Do "Browser tests" A and B below on the unchanged code and note the times.

### 1. New file `osmOutage.js`, beside `OsmClient.js`

```js
const outageMs = 30_000;
const refreshIntervalMs = 15 * 60 * 1000;

const quarterHour = (time) => Math.floor(time / refreshIntervalMs);

// Remembers for a short time that OSM can't be reached, so that one page load doesn't wait for every request to fail
export class OsmOutage {
    #failedAt = null;
    #successes = 0;

    // Read this before a request, and pass it to recordFailure if the request fails
    get successes() {
        return this.#successes;
    }

    recordSuccess() {
        this.#successes++;
        this.#failedAt = null;
    }

    // If another request succeeded in the meantime, OSM is up and only this item is failing
    recordFailure(now, successesBefore) {
        if (this.#successes === successesBefore) {
            this.#failedAt = now.getTime();
        }
    }

    // Never lasts into the next quarter hour, as that's when the board refreshes and must try OSM again
    isOngoing(now) {
        if (this.#failedAt === null) return false;

        const time = now.getTime();
        const elapsed = time - this.#failedAt;
        // Negative if the clock has been corrected since
        return elapsed >= 0 && elapsed < outageMs && quarterHour(time) === quarterHour(this.#failedAt);
    }
}
```

### 2. `OsmClient.js`

**a. Setup.** Import `OsmOutage`. Beside `requestTimeoutMs` (line 13) add:

```js
// Used when there is saved data to show instead, or OSM is already known to be unreachable
const quickRequestTimeoutMs = 3_000;

// Shared, as each request to the noticeboard's server creates its own client
const sharedOutage = new OsmOutage();
```

Rename the existing constant to `defaultRequestTimeoutMs`, and the new one to `defaultQuickRequestTimeoutMs`, so that the constructor options can be called `requestTimeoutMs = defaultRequestTimeoutMs` and `quickRequestTimeoutMs = defaultQuickRequestTimeoutMs`. Add a third option, `outage = sharedOutage`. Store all three in private fields, in the style of `#retryDelayMs`.

**b. `#fetchAndCache` (line 126).** Replace it with:

```js
// Private method: Fetch from API and store in cache, falling back to stale data
async #fetchAndCache(url, cacheFile, { select, countAsStale }) {
    console.log(`OsmClient.#fetchAndCache: ${url}, ${cacheFile}`);

    const stale = await this.#readStaleCache(cacheFile);
    const inOutage = this.#outage.isOngoing(this.#now());

    if (stale && inOutage) {
        console.log(`OsmClient.#fetchAndCache: OSM couldn't be reached a moment ago, so not trying ${url}`);
        return this.#useStale(url, stale, countAsStale);
    }

    const successesBefore = this.#outage.successes;
    try {
        const data = await this.#fetchWithRetry(url, cacheFile, select, {
            timeoutMs: stale || inOutage ? this.#quickRequestTimeoutMs : this.#requestTimeoutMs,
            retry: !inOutage
        });
        this.#outage.recordSuccess();
        return data;
    } catch (error) {
        console.error(`OsmClient.#fetchAndCache: Unable to fetch ${url}`, error);

        // Other errors, such as a refusal, don't mean that OSM is down
        if (error instanceof OsmRequestError && error.retryable) {
            this.#outage.recordFailure(this.#now(), successesBefore);
        }

        if (!stale) {
            console.error(`OsmClient.#fetchAndCache: No usable data or cache for ${url}`);
            throw error;
        }
        return this.#useStale(url, stale, countAsStale);
    }
}

#useStale(url, stale, countAsStale) {
    console.warn(`OsmClient.#useStale: Using stale data for ${url}, ${stale.ageMinutes} minutes old`);
    if (countAsStale && (this.#staleSince === null || stale.savedAt < this.#staleSince)) {
        this.#staleSince = stale.savedAt;
    }
    return stale.data;
}
```

**c. `#fetchWithRetry` (line 148).** Add a last parameter, `{ timeoutMs, retry }`. Throw at once if `!retry`, as well as for the existing condition. Pass `timeoutMs` to both `#fetchFresh` calls.

**d. Pass `timeoutMs` down to the request:**

- `#fetchFresh(url, cacheFile, select, timeoutMs)` calls `this.#callOsm(url, timeoutMs)`.
- `#callOsm(url, timeoutMs, tokenRefreshed = false)` passes it to `#getOsmToken(timeoutMs)` and `#request`, and in the 403 path calls `this.#callOsm(url, timeoutMs, true)`.
- `#getOsmToken(timeoutMs)` passes it to `#request`.
- `#request(url, options, timeoutMs)` uses `AbortSignal.timeout(timeoutMs)`.

### 3. `tests/support/osmFakes.js`

- In `fakeFetch`, call function replies with the request's options: `next(options)`.
- Add a reply that never answers. The interval is needed because `AbortSignal.timeout` doesn't keep Node running:

```js
// Never answers, like a hung server, until the request's time limit is reached
export const hang = ({ signal }) => new Promise((resolve, reject) => {
    const keepAlive = setInterval(() => {}, 1000);
    signal.addEventListener('abort', () => {
        clearInterval(keepAlive);
        reject(signal.reason);
    });
});
```

- In `setup`, take `outage = new OsmOutage()` as an option and pass it to the client, so tests never share the real one. Also return `newClient`, a function that creates another client with the same options (including `fetch`, `cacheDir` and `outage`), and use it to create `client`.

### 4. Tests

**New `tests/osmOutage.test.js`** (use fixed `Date`s, with `Date.UTC`):

1. Not ongoing at first. Ongoing just after a failure, and 29 seconds after. Not ongoing at 30 seconds.
2. A failure at 14:29:55 is ongoing at 14:29:59 and not at 14:30:00.
3. Not ongoing if the time is before the failure.
4. A success ends it.
5. A failure isn't recorded if there was a success after `successes` was read.

**New `tests/osmClient.outage.test.js`.** Pass a fixed `now` well inside a quarter hour, for example `() => new Date(time)` with a `let time` that the test can change. `writeCache` uses the real clock for file times, so base `time` on a real date: take `Date.now()`, round down to the quarter hour and add 1 minute. Use `ageMinutes: 60`. `writeCache` only writes the `getTerms` file, so write `api.php_action=getSectionConfig.json` in `cacheDir` by hand and age it with `fs.utimesSync`, as `osmClient.retry.test.js` line 192 onwards does.

1. After `getTerms` fails twice with a network error, a **second client** (`newClient()`) reading `getSectionConfig` gets its saved copy with no more fetch calls, and its `staleSince` is set.
2. The same, for two 503 replies, and for two hangs (with `quickRequestTimeoutMs: 20`).
3. A 404 and a `status: false` reply don't start an outage: the next request calls OSM.
4. One failure and then a success returns fresh data, `staleSince` is null, and the next request calls OSM.
5. During an outage, a request with no saved copy makes exactly one call. If it succeeds, its data is returned and the next request with a saved copy calls OSM.
6. During an outage, a request with no saved copy that fails makes exactly one call and throws.
7. After the outage, 31 seconds later, OSM is tried again. Also at the next quarter hour, when the failure was 5 seconds before it.
8. One item failing while another succeeds doesn't start an outage: start `getTerms` with a first reply that fails, let `getSectionConfig` succeed, then let the retry of `getTerms` fail. Function replies that wait on promises held by the test keep the order certain.
9. Time limits: with `requestTimeoutMs: 60_000` and `quickRequestTimeoutMs: 20`, two hangs with a saved copy give the saved data promptly (give the test `{ timeout: 5000 }`). With the two values swapped and no saved copy, two hangs throw promptly.

The existing tests should pass unchanged. If one doesn't, tell plan-osm rather than changing it.

### 5. `README.md`, line 21

After "Network errors, timeouts and server errors are retried once.", add:

> If the retry fails too, the app stops trying OSM for up to 30 seconds and uses saved responses straight away, so the board isn't left blank while every request fails in turn. It also waits less time for an answer (3 seconds rather than 10) when it has a saved response to use instead.

## Decisions and rejected alternatives

- **3 seconds.** Saved file times on the development machine show OSM answering in under about 1.5 seconds, even with around 35 requests at once. The Pi may be slower, but hasn't been measured. A shorter limit risks a false warning bar for 15 minutes; a longer one leaves the board blank for longer.
- **Keep the retry after a hang**, rather than one 5 second limit for everything. It costs 2 seconds, but one lost connection still recovers without the bar.
- **Shared state in the server's memory**, not the database or an ID sent by the browser. There is one server process, and losing the state in a restart does no harm.
- **Its own small class, passed in as an option.** This matches how `state` and `now` are passed in, and stops tests affecting each other.
- **An outage doesn't stop requests with no saved copy**, as the issue suggests, but they get one short try. Otherwise one missing item would bring back a 21 second wait.
- **Unreadable responses count.** The code already treats them as retryable, and they include downloads that time out part-way and maintenance pages.
- **No layering or dependency changes.** The browser code, `Queries.js` and `app.js` don't change.

## Gotchas

- Requests already in flight when an outage starts carry on until they finish. That's fine, as requests made together also time out together.
- A manual reload (clicking the "Loaded" time) within 30 seconds of a failure shows saved data without trying OSM. This is accepted.
- `cache/` also holds the app's database (`token.db`), so never delete the folder. Its contents are real data, so don't copy them into tests or messages.
- Don't try to make OSM fail by changing its address, token or the API state.

## Verification

### Automated

`npm test` passes, including the 140 existing tests.

### Browser tests, run by impl-osm

Create `block-osm.mjs` in your scratchpad directory, **not in the repo**:

```js
import dns from 'node:dns';
const lookup = dns.lookup;
let blocked = 0;
dns.lookup = (host, ...args) => {
    const mode = process.env.OSM_BLOCK;
    if (!host.includes('onlinescoutmanager') || (mode === 'once' && blocked > 0)) return lookup(host, ...args);
    blocked++;
    if (mode === 'hang') return; // never answers
    process.nextTick(args.at(-1), Object.assign(new Error('blocked for testing'), { code: 'ENOTFOUND' }));
};
```

If port 3000 is in use, ask the user to stop that server. Stop only servers you started.

Before each test, start a **new** server process, so no outage is remembered. To make the saved responses old, run this from the repo root in PowerShell: `Get-ChildItem cache\*.json | ForEach-Object { $_.LastWriteTime = (Get-Date).AddHours(-3) }`

To start a blocked server in PowerShell: `$env:OSM_BLOCK = 'refuse'; node --import file:///<path to>/block-osm.mjs app.js` (or `hang`, or `once`).

To measure a load, open the page, wait for the cards, then run this in the page. It gives the seconds until the last API answer arrived: `Math.max(...performance.getEntriesByType('resource').filter(e => /api\/(evenings|sections)/.test(e.name)).map(e => e.responseEnd)) / 1000`

First, run `node app.js` normally and load the page once, so everything it needs is saved. Note which cards show.

- **A. Refused.** Age the files, start with `refuse`, load the page and measure. After the change: under 3 seconds, with the same cards and the gold bar.
- **B. Hanging.** Age the files, start with `hang`, load the page and measure. After the change: under 9 seconds (expected about 7), with the same cards and the gold bar. Before the change this may take 2 to 3 minutes; stop at 4 minutes and report that.
- **C. Brief fault.** Age the files, start with `once` and load the page. Fresh cards and no bar. The server's log shows one "Retrying" line.
- **D. Recovery.** Age the files, start with `refuse` and load the page, so the bar shows. Leave the page open, stop the server, start it with plain `node app.js` and click the "Loaded" time. The bar goes away.
- **E. Next refresh.** Age the files, start with `refuse`, and load the page about a minute before a quarter hour. When the quarter hour passes, the server's log shows a new attempt ("Retrying") rather than only "not trying".

Clear `$env:OSM_BLOCK` and stop your servers when finished.

### Commit and deployment

Set the entry in `Plans/WIP.md` to `In progress`, then `Awaiting verification`. Report to plan-osm with the before and after times. Don't commit until the user has checked the result and said so. Use `Refs #36` in the commit message, not `Fixes`, so that the issue stays open until the Pi has been checked.

On the Pi, run `~/osm-noticeboard/scripts/update.sh`, then reload the kiosk page. This joins the visit already planned for the other issues.
