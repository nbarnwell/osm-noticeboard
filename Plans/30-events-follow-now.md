# Make upcoming events follow the `now` parameter (GitHub #30)

## Goal

Opening the board with `?now=` changes the current and next sessions, but Upcoming Events still uses the real date, so the board mixes two dates. Use the same `now` for both. This also lets the events list be checked on the board when nothing is upcoming from today.

## Before starting

#16 (sort upcoming events by date) must be committed first. It adds `upcomingEvents.js` and changes the same route. When this plan was written it was uncommitted in the working tree, awaiting the user's verification. If it still is, stop and ask the user; don't mix the two changes. Line numbers below include the #16 changes.

## Steps

### 1. Add `nowParameter.js` in the repo root

Move the parsing out of the evenings route (`app.js:124-137`) into Express middleware:

```js
import { DateTime } from 'luxon';

// Express middleware: puts the time to treat as "now" in res.locals.now
export function readNow(req, res, next) {
    const nowParam = req.query.now;
    const now = nowParam === undefined ? DateTime.now() : DateTime.fromISO(nowParam);

    if (!now.isValid) {
        return res.status(400).json({
            error: "Invalid 'now' parameter",
            message: `The 'now' query parameter must be a valid ISO 8601 date-time string, e.g. 2025-04-03T19:15:00. Current value: '${nowParam}'`
        });
    }

    res.locals.now = now;
    next();
}
```

### 2. Use it in both routes: `app.js`

- Import it next to `selectUpcomingEvents` (`app.js:8`).
- Evenings (`app.js:120-137`): register as `app.get('/api/evenings', readNow, asyncHandler(...))`, and replace the parsing block with `const { now } = res.locals;`. The rest of the route is unchanged.
- Events (`app.js:195-207`): register with `readNow` in the same way, and return `selectUpcomingEvents(events, term.startDate, res.locals.now)`.
- Keep the `DateTime` import, which the evenings route still uses.

### 3. Make `now` required: `upcomingEvents.js:8`

Remove the `= DateTime.now()` default from `selectUpcomingEvents`. The route now always passes it, and the default would hide a caller that forgets. The comment above the function says "from today"; change it to "from the date of `now`".

### 4. Send `now` from the board: `public/index.js`

- `loadSessionData` (line 144): add `now` as a fourth parameter.
- Line 190: pass `{ now: now.toISO() }` as the second argument to `get`, as `fetchSessions` does at line 107.
- Line 256: pass `now` in the call from `reloadData`, its only caller.

### 5. Tests

**New `tests/nowParameter.test.js`**, calling `readNow` with small fake `req`, `res` and `next` objects:

1. A valid `now` is parsed into `res.locals.now`, and `next` is called once.
2. With no `now`, the current time is used. Mock `Date` with `t.mock.timers`.
3. An invalid value, and an empty one, get a 400 with the existing error body, and `next` is not called.

**`tests/noticeboardStartup.test.js`**, whose fake `fetch` currently records only path names. Also record the `now` search parameter for each request, without changing `page.requests`, which other tests use.

4. With `window.location.search` set to `?now=2026-01-14T18:45:00`, the evenings and events requests carry the same `now`, and it is that instant rather than the mocked clock's 19:10. Compare instants, not strings, because `toISO()` adds milliseconds and an offset. Restore `search` to `''` in `t.after`, as `window` is shared between tests.
5. With no `?now=`, both requests carry the mocked current time.

**`tests/upcomingEvents.test.js`** already passes `now` everywhere, so it needs no change.

## Decisions and rejected alternatives

The user decided that events should use the same date as the sessions, and that this is a bug. The rest are small choices made while planning, which the user has not specifically reviewed.

- **Middleware, rather than a function that throws an error with a 400 status.** Route errors don't reach the app's error handler (#18), so throwing would not give the JSON 400 that `/api/evenings` returns today.
- **Share the parsing.** Both routes need the same rule and the same error, and are in the same app.
- **`now` stays optional in the API**, so existing callers of either route keep working.
- **No README change.** It doesn't mention `?now=`.

## Edge cases and gotchas

- An invalid `now` on `/api/evenings` is now rejected before OSM is asked for the terms. The response is the same.
- An invalid `?now=` in the board's own address never reaches the server: `toISO()` returns null and `get` drops null values. The board then finds no session and doesn't request events. This is existing behaviour; leave it.
- `now` reaches the server with a UTC offset and Luxon converts it to the server's time zone, so "today" is the server's day. The kiosk and server are the same machine, so this doesn't matter here.
- Events are still limited to six months from the term's start, and the term comes from the session being shown.
- Leave #18, #19 and the missing-start-time problem in `EventViewModel.js` alone.

## Verification

1. `npm test`: all existing tests (47 when this was written) and the new ones pass. The code above has not been run. Confirm that test 4 fails without step 4.
2. Manually, with the app running, open `http://localhost:3000/?now=2026-11-01T19:15:00`. Upcoming Events should be in date order with nothing before 1 November. In the OSM data cached on 22 December 2026, the sections had these events from that date:

   | Section | Events |
   | --- | --- |
   | 8757 | 1, 8 and 24 November, 18 December |
   | 5779 | 8 November, 15 and 18 December |
   | 34998 | 7 and 8 November, 18 December |

   Which section appears depends on the next session after that time. Sections 59369 and 68898 had no cached events to compare with.
3. Open the board without `?now=`. It still loads and uses today's date.
4. Open `http://localhost:3000/api/evenings?now=nonsense` and `http://localhost:3000/api/sections/8757/terms/941224/events?now=nonsense`. Both return a 400 with the "Invalid 'now' parameter" JSON.

The commit message should include `Fixes #30`.
