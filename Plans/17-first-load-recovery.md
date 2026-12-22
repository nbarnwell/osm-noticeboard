# Recover when the noticeboard's first data load fails (GitHub #17)

## Goal

In `public/index.js` the `DOMContentLoaded` handler awaits the first data load, with no error handling, before it applies the Knockout bindings, starts the clock, wires up the manual reload and schedules auto-refresh. If that load fails, none of those happen and the kiosk stays broken until someone reloads the page. After this change they always happen, so the board recovers at the next quarter-hour refresh.

## Steps

### 1. Restructure the startup handler: `public/index.js:208-253`

Make the first load go through the existing `reloadData` (`public/index.js:261`), which already catches and logs its errors. The handler becomes:

```js
document.addEventListener("DOMContentLoaded", async function () {
  const indexViewModel = new IndexViewModel();

  // None of this depends on the data, so a failed first load can't prevent it
  ko.applyBindings(indexViewModel);
  startClock();
  applyRandomBackground();

  // Add click handler to timestamp for manual refresh
  const timestampElement = document.getElementById('page-timestamp');
  if (timestampElement) {
    timestampElement.addEventListener('click', async () => {
      console.log('[Noticeboard] Manual reload triggered');
      await reloadData(indexViewModel);
    });
  }

  // Never rejects: errors are logged and the next refresh tries again
  await reloadData(indexViewModel);

  setupAutoRefresh(indexViewModel);
});
```

This removes the handler's own `now` parsing, `fetchSessions`, `loadSessionData` and `setPageLoadTimestamp` calls, because `reloadData` does all of them.

### 2. Keep the "current session" log line: `public/index.js:270`

Move the `if (currentSession == null) { console.log(...) } else { ... }` block from the old handler (lines 223-227) into `reloadData`, straight after its `fetchSessions` call. It will now also log on each refresh, which is fine.

### 3. Add `tests/noticeboardStartup.test.js`

There are no front-end tests yet. `public/index.js` can be imported in Node because the package is `"type": "module"`, and `npm test` picks up `tests/*.js`. No new dependency is needed: `luxon` is already installed, and small fakes cover the rest.

- Set the globals `luxon`, `ko`, `window` (`location.origin`, `location.search`), `document` and `fetch` **before** loading the page script, then load it with a dynamic `await import('../public/index.js')`. A static import is hoisted above the assignments, and `index.js:9` reads `luxon` as soon as it is evaluated.
- The module is evaluated once, so capture the `DOMContentLoaded` handler from the fake `document.addEventListener` and call it in each test with fresh fakes.
- `ko` fake: `observable` (getter/setter function), `observableArray` (the same plus `push`), `computed` (function that calls its callback), and `applyBindings` (records the view model).
- `document` fake: `body.style`, and `getElementById` returning stored elements for `page-clock` and `page-timestamp`, each with `style`, `textContent` and an `addEventListener` that records handlers.
- `fetch` fake: route on URL path, with a switch to make `api/evenings` fail. Return plain objects (`{ ok, status, statusText, json, text }`) so that a single `setImmediate` flushes the whole promise chain.
- Use `t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: ... })`. This stops the clock interval keeping the process alive and allows ticking to the next refresh. Leave `setImmediate` unmocked for flushing.
- Silence `console` with `t.mock.method`, as `tests/support/osmFakes.js` does.

Tests:

1. **First load fails with HTTP 500:** the handler resolves, bindings have been applied, the clock has text, and `page-timestamp` has no "Loaded:" text.
2. **Recovery:** after a failed first load, make `api/evenings` succeed, tick to the next quarter hour and flush. The bound view model's `currentSession()` is populated and the timestamp shows "Loaded:".
3. **Network error:** the same as test 1, with `fetch` rejecting.
4. **Failure later in the load:** `api/evenings` succeeds but `api/sections/:id` fails. The handler resolves, a refresh is still scheduled, and a later one succeeds.
5. **Manual reload after a failed first load:** calling the recorded click handler loads the data.
6. **Successful first load:** the view model is populated without waiting for a refresh.

Confirm that tests 1-5 fail against the old handler. The harness has been designed from reading the code but not run, so adjust the fakes if needed.

### 4. README: "When Online Scout Manager is unavailable"

Add: "If the board can't load its data when the page first opens, it tries again at the next quarter hour."

## Decisions and rejected alternatives

- **Reuse `reloadData` for the first load** rather than adding a second `try/catch` in the handler. The two paths were near-identical copies, and the missing error handling came from that duplication.
- **Call `setupAutoRefresh` after the first load, not before.** `reloadData` never rejects, so it is always reached. Scheduling first would let a load that straddles a quarter hour overlap the refresh, and the older result could overwrite the newer one for 15 minutes. The refresh loop already waits for each load in the same way.
- **No faster retry after a failed first load.** The issue asks for recovery at the next refresh, and the server already retries OSM calls. Extra polling would also use up rate-limited calls.
- **No on-screen error message.** That is #20. Leave the timestamp blank after a failure, since "Loaded: ..." would be untrue.
- **No new packages (such as jsdom) and no new modules.** The fakes are small, and the fix doesn't need the page script split up.

These are small choices made while planning; the user has not specifically reviewed them.

## Edge cases and gotchas

- `ko.applyBindings` must run exactly once per page. Calling it again on the same nodes throws.
- Binding before data arrives is safe: all four observables start `undefined`, and `index.html` only uses them through `with:` and `ko if:`. It also hides the unbound placeholder cards that currently show while data loads.
- `applyRandomBackground` catches its own errors, so it needs no `await`.
- `AUTO_REFRESH_ENABLED` (`index.js:259`) is a module-level `const` declared below the handler. That is fine, as the handler runs after the module has been evaluated.
- After a failed first load the timestamp label is an almost empty white box. Its click handler still works, but there is little to aim at. Improving that belongs with #20.
- **Not covered:** if the Node server isn't up when Chromium opens the page, the page itself never loads, so no change in `index.js` can help. The same goes for the CDN scripts (`luxon`, `knockout`) failing to load. This fix covers failures of the data requests once the page is loaded. Mention this limit to the user when reporting back, rather than widening the change.
- Leave the neighbouring bugs alone: #16 (event sorting) and #18 (error handler order). Because of #18, API failures return Express's default 500 page, but `get()` throws on any non-OK status, so this fix doesn't depend on it.

## Verification

1. `npm test`: the 28 existing tests and the new ones pass, and the process exits promptly (a hang means a real timer leaked).
2. Manually, with the app running:
   - In Chrome DevTools, block requests matching `*/api/evenings*` and reload. The clock ticks, no placeholder cards show, and the console logs "Error reloading data" followed by "Next auto-refresh scheduled at ...".
   - Unblock, then wait for the next quarter hour without reloading. The board fills in and the "Loaded:" timestamp appears.
   - Reload normally. The board looks as it did before, including the background image, and clicking the timestamp still reloads the data.

Commit message should reference the issue with `Fixes #17`, as earlier commits do.
