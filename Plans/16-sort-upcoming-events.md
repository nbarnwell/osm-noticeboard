# Sort upcoming events by date (GitHub #16)

## Goal

The board shows the first five upcoming events, but the sort in the events route (`app.js:204`) does nothing: it parses OSM's `dd/MM/yyyy` dates as ISO, and its comparator returns a boolean. The board therefore relies on the order OSM returns. Sort soonest first before keeping five, so that a sooner event can't be missed.

## Steps

### 1. Add `upcomingEvents.js` in the repo root, beside `Queries.js`

`app.js` starts listening on port 3000 when it is imported, so the route can't be unit tested as it stands. Move the selection into a pure function:

```js
import { DateTime } from 'luxon';

const MAX_EVENTS = 5;

const parseEventDate = (event) => DateTime.fromFormat(event.date, 'dd/MM/yyyy');

// The soonest events from today up to six months after the term starts, soonest first
export function selectUpcomingEvents(events, termStartDate, now = DateTime.now()) {
    const today = now.startOf('day');
    const to = DateTime.fromISO(termStartDate).plus({ months: 6 });

    return events
        .map(event => ({ event, date: parseEventDate(event) }))
        .filter(({ date }) => date >= today && date <= to)
        .sort((a, b) => a.date - b.date)
        .slice(0, MAX_EVENTS)
        .map(({ event }) => event);
}
```

### 2. Use it in the events route: `app.js:203-214`

Replace those lines (from `const events = ...` to `return res.json(upcomingEvents);`) with:

```js
    const events = (await queries.getEvents(sectionId, termId)).items;

    return res.json(selectUpcomingEvents(events, term.startDate));
```

Add `import { selectUpcomingEvents } from './upcomingEvents.js';` next to the `Queries` import (`app.js:7`). Keep the `DateTime` import, because the evenings route uses it.

### 3. Add `tests/upcomingEvents.test.js`

Use `node:test` and `node:assert/strict`, like the other tests. Pass a fixed `now` (such as `DateTime.fromISO('2026-01-14T19:10')`) and a term start of `2026-01-05`. No fakes are needed.

1. Events supplied out of order come back soonest first. Use dates where text order differs from date order, such as `01/03/2026`, `15/02/2026` and `28/01/2026`.
2. With more than five eligible events and the soonest supplied last, the soonest five are returned, including that last one.
3. An event today is included even though `now` is in the evening; yesterday's is excluded.
4. An event exactly six months after the term start (`05/07/2026`) is included; the day after is excluded.
5. Events on the same date keep the order OSM gave them.
6. An event with an unreadable date (such as an empty string) is left out and doesn't disturb the order of the rest.
7. The input array is not changed.

## Decisions and rejected alternatives

These are small choices made while planning; the user has not specifically reviewed them.

- **A pure function in its own file**, rather than correcting the comparator inline, so that the fix can be tested. Splitting `app.js` into routes and controllers is #3 and is not part of this.
- **Filter before sorting.** Comparisons with an invalid date are false, so the filter removes unreadable dates before they can give the comparator `NaN`.
- **No time-of-day tie-break.** The issue asks for date order only, and OSM can return a null `starttime`. The sort is stable, so same-day events keep OSM's order.
- **Keep the existing rules**: today onwards, six months from the term start, five events, and unchanged event objects in the response.
- **No front-end change.** `public/index.js:194` displays events in the order the API returns them.
- **No README change.** It doesn't describe event ordering.

## Edge cases and gotchas

- In the three cached OSM responses checked on 22 December 2026, dates really are `dd/MM/yyyy` and events were already in date order. The board may therefore look the same before and after, so the unit tests are the real proof of the fix. Whether OSM guarantees that order is unknown.
- Leave these neighbouring problems alone, and mention them to the user if relevant:
  - `EventViewModel.js` calls `substring` on start and end times, which would throw for a null one. The cached data has null `starttime` values, though only on 2023 events.
  - An unknown `termId` makes `term` undefined, so `term.startDate` throws and gives a 500. This is existing behaviour.
  - #18 (error handler order) and #19 (`DELETE /api/cache`) are separate issues in the same file.

## Verification

1. `npm test`: the 40 existing tests and the new ones pass. The function above has not been run, so adjust it if a test shows a mistake.
2. Confirm that tests 1 and 2 fail if the `.sort(...)` line is temporarily removed, then restore it.
3. Manually, with the app running, open the board: Upcoming Events shows at most five events, soonest first, none before today. If no events are eligible, the section is absent, as before.

The commit message should include `Fixes #16`, as earlier commits do for their issues.
