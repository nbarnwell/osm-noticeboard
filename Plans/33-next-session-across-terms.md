# Show the next session even when its term hasn't started (GitHub #33)

## Goal

After the last meeting of a term the board goes blank, because `/api/evenings` only loads terms that include today's date. Whenever no session is running, the board should show the next session and the upcoming events for its section, whichever term that session is in.

## Required behaviour (confirmed by the user)

- **No session running:** always show the next session across all sections, with its section's upcoming events, even if its term hasn't started.
- **15 minutes' grace:** a finished session stays on screen for 15 minutes, unless another has already started. `public/index.js:127-131` already does this. Don't change it.
- **No next session in any term:** show nothing for now. The fallback message is #24, not this change.

When a session is running, "next session" means that section's next one, as it does today. It should now be found in a later term too.

## Steps

### 1. Add `evenings.js` in the repo root, beside `upcomingEvents.js`

`app.js` starts listening when it is imported, so the route can't be unit tested. Move the route's logic into a function that is given `queries`:

```js
import { DateTime } from 'luxon';

const termStart = (term) => DateTime.fromISO(term.startDate);
const termEnd = (term) => DateTime.fromISO(term.endDate).endOf('day');

const isMidnight = (time) => time.hour === 0 && time.minute === 0;
const isUntimed = (evening) => isMidnight(evening.startDateTime) || isMidnight(evening.endDateTime);

// Evenings without a set time go last, as they do on the board
const byTimedThenSoonest = (a, b) =>
    (isUntimed(a) - isUntimed(b)) || (a.startDateTime - b.startDateTime);

// Every evening in the current terms. A section with none left to come also gets its next
// evening from a later term.
export async function getEvenings(queries, now) {
    const termsBySection = Map.groupBy(await queries.getTerms(), term => term.sectionId);

    const evenings = await Promise.all(
        [...termsBySection.values()].map(terms => getSectionEvenings(queries, terms, now)));

    return evenings.flat();
}

async function getSectionEvenings(queries, terms, now) {
    const currentTerms = terms.filter(term => termStart(term) <= now && termEnd(term) >= now);

    const evenings = (await Promise.all(currentTerms.map(async term => {
        const termEvenings = await getTermEvenings(queries, term);
        return Promise.all(termEvenings.map(evening => addBadgeLinks(queries, evening)));
    }))).flat();

    if (evenings.some(evening => evening.startDateTime > now)) {
        return evenings;
    }

    const next = await findNextEvening(queries, terms, now);
    return next ? [...evenings, await addBadgeLinks(queries, next)] : evenings;
}

// One term at a time, stopping at the first with an evening, to limit requests to OSM
async function findNextEvening(queries, terms, now) {
    const laterTerms = terms
        .filter(term => termStart(term) > now)
        .sort((a, b) => termStart(a) - termStart(b));

    for (const term of laterTerms) {
        const upcoming = (await getTermEvenings(queries, term))
            .filter(evening => evening.startDateTime > now)
            .sort(byTimedThenSoonest);

        if (upcoming.length > 0) {
            return upcoming[0];
        }
    }

    return null;
}

async function getTermEvenings(queries, term) {
    const programme = await queries.getProgramme(term.sectionId, term.id);

    if (!Array.isArray(programme?.items)) {
        return [];
    }

    return programme.items.map(evening => ({
        id: evening.eveningid,
        sectionId: evening.sectionid,
        termId: term.id,
        title: evening.title,
        startDateTime: DateTime.fromISO(evening.meetingdate + 'T' + evening.starttime),
        endDateTime: DateTime.fromISO(evening.meetingdate + 'T' + evening.endtime),
        notesForParents: evening.notesforparents,
        parentsRequired: parseInt(evening.parentsrequired)
    }));
}

async function addBadgeLinks(queries, evening) {
    const detail = await queries.getProgrammeDetail(evening.sectionId, evening.termId, evening.id);
    return { ...evening, badgeLinks: detail.items[0].badgelinks };
}
```

### 2. Use it in the route: `app.js:118-160`

Replace everything in the handler between the first log line and the last with one call:

```js
app.get('/api/evenings', readNow, asyncHandler(async (req, res) => {
    const { now } = res.locals;

    console.log(`Fetching evenings for: ${now.toISO()}`);

    const evenings = await getEvenings(new Queries(), now);

    console.log(`Returning ${evenings.length} evenings for: ${now.toISO()}`);

    res.json(evenings);
}));
```

Import `getEvenings` beside the other local imports. Remove the `DateTime` import from `app.js` if nothing else there uses it.

### 3. Leave the page script alone

`public/index.js` needs no change. It already picks the next session from what the server returns, and asks for events using that session's section and term.

### 4. Add `tests/evenings.test.js`

Use a fake `queries` object that records its calls, in the style of `tests/upcomingEvents.test.js`. Cover:

1. Mid-term: returns every evening of the current term with `badgeLinks`, and doesn't request a later term's programme.
2. After the last meeting, with the term still open: also returns the section's first evening from next term, with next term's `termId` and its `badgeLinks`.
3. During the last meeting: returns both the running evening and next term's first one.
4. Today falls between two terms: returns next term's first evening.
5. Next term has no evenings (try both `items: []` and a response with no `items`): uses the term after it.
6. No evenings in any later term: returns only the current term's evenings, without an error.
7. Two sections, only one of which has run out: looks ahead for that section only.
8. Looking ahead requests details for one evening only, and doesn't request terms after the one where it was found.
9. Later terms supplied out of date order: the earliest is used.
10. In the later term, an evening with a set time is chosen over an earlier one at 00:00, and one at 00:00 is used if there is nothing else.
11. A meeting on the evening of the term's last day is returned that day.
12. A failed programme request for a later term rejects, rather than being hidden.

### 5. Add page tests to `tests/noticeboardStartup.test.js`

Let a test replace the evenings the fake server returns (for example a `page.evenings` value, defaulting to `[session]`). Existing tests must keep passing unchanged. Cover:

1. The only evening is in a later term: `nextSession()` shows it, there is no current session, and events are requested from that evening's section and term.
2. A session that ended 10 minutes ago is still the current one.
3. A session that ended 16 minutes ago is not, and the next session is shown.
4. One session ended 5 minutes ago and another section's has started: the running one is current.

## Decisions and rejected alternatives

- **Look ahead on the server, only for sections that have run out.** Always loading the next term would add a request for every meeting in it on each refresh. This adds, for each section that has run out, one programme request for each later term tried, plus one details request.
- **Return one evening from the later term, not all of them.** The board only shows one next session.
- **Keep looking past an empty term.** The user wants the next session shown whichever term it's in.
- **A plain function given `queries`, in one file.** This follows `upcomingEvents.js`. The app is too small for more structure.
- **Let a failed look-ahead fail the load.** The board then keeps what it was showing and tries again at the next refresh. Hiding the error could show the wrong next session. `OsmClient` already retries and falls back to saved data.
- **The rule for 00:00 times is repeated on the server** rather than shared with the browser script. It is a couple of lines, and there is no module that both use.
- **The term's end date now includes that whole day.** At present a term stops counting at 00:00 on its last day, so a meeting that evening would be missed.
- **Only the board's own next session's section provides events.** The user ruled out showing other sections' events.

## Gotchas

- On the board, evenings at 00:00 sort after every evening with a set time (`public/index.js:115-125`, deliberate, commit `214898d`). So if one section's only remaining meeting has no set time, another section's timed meeting next term is shown first. Don't change this here. The user has been told.
- `sectionId` on an evening comes from OSM's `sectionid`. Keep it as supplied, because the page compares the values with `===`.
- Evenings with a missing time become invalid dates. Comparisons with them are false, so they are never chosen as next. This is the same as now.
- `Map.groupBy` needs Node 21, and the Pi has 22.15.

## Verification

Automated: `npm test` passes, including the 58 tests that existed before.

Manual, by the user, with `npm run start`:

1. Open `/?now=2026-12-22T19:00:00`. The board shows the soonest session in next term, and that section's upcoming events if it has any. If it's blank, open `/api/evenings?now=2026-12-22T19:00:00` and look for a session dated 2027. If there is none, check whether next term's sessions have been added in OSM. When this was written nobody had confirmed that they had.
2. Open `/?now=2026-12-17T17:30:00`, during the term's last meeting. It shows as the current session, with that section's first meeting of next term as the next one, if it is in OSM.
3. Open `/?now=2026-12-17T18:10:00`, then `/?now=2026-12-17T18:16:00`. That meeting ended at 18:00, so it shows as current in the first and not in the second.
4. Open `/?now=2026-12-01T17:30:00`, in the middle of term. It shows the same as before the change.

After pushing, run `~/osm-noticeboard/scripts/update.sh` on the Pi. The user can't get to it at the moment, so this joins the visit for #21 and #31.

Use `Refs #33` in the commit message, not `Fixes`, so that the issue stays open until the Pi check.
