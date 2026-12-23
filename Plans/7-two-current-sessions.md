# Show up to two sessions at once, and keep ongoing events listed (GitHub #7)

## Goal

The board has room for one "Now" session, so when two overlap the second is left out. A session whose times were forgotten in OSM never shows as "Now" at all. Events also vanish from Upcoming Events after their first day, even if they last a weekend.

Show up to two sessions side by side, never alternating, because someone may look up at any moment and must see their own section. Show sessions without times all day, so the mistake gets noticed. Keep events listed until they finish, and highlight the ones under way.

## Before starting

- Line numbers are from commit f3d85a2. All 189 tests passed there.
- `public/images/scouts-logo.png` (2195x619, white on transparent, supplied by the user) is untracked. It belongs in this change's commit.
- `Plans/WIP.md` already has an unrelated wording change, which can go in the same commit.
- No new packages.

## Behaviour

**Which sessions are "Now"**

1. A session is *untimed* if its start or end is 00:00 or missing. This is the existing convention, extended to missing times.
2. Timed candidates are those with `start <= now <= end`. If there are none, use timed sessions that ended up to 15 minutes ago (the existing grace period).
3. Untimed candidates are those whose date is today. They count all day.
4. Put all candidates in this order: no location first, then timed before untimed, then start time, then ID. Take the first two.

No location means the session is at the hut. Any location text means it is elsewhere. Location only affects the order above; it never hides a session while there is a free space.

**Next session**

- No current session: the first session after `now`, from any section, as today.
- One or two current sessions: for each, the first session in the same section with `start > now`.
- "First" uses the existing sort (timed before untimed, then start, then ID).

**Layout**

| | 0 or 1 current session | 2 current sessions |
|---|---|---|
| Header | Section logo, group and section name, as now | Scouts logo and group name only |
| Session cards | As now | Compact, each with a teal strip holding its section's logo and name |
| Badges | 100px | 25px |
| Description | In full | First two lines |
| Next | "Next time" card, or the "Keep an eye open..." card | One "Next time" line on each session card; neither of those cards |
| Events | That section's | Both sections', merged, at most five |

On every session card, including "Next time":

- Show `Location: ...` when there is one, next to the parent helpers line.
- For an untimed session, show `No time set in OSM` in place of the two times, followed by the date.

**Events**

- An event ends on `enddate` at `endtime`. With no end date (or one before the start), it ends on its start date. With no end time (null, empty or 00:00), it ends at the end of that day. If the end would still not be after the start, use the end of the end day.
- List it until that moment. Today a one-day event stays until midnight; it will now go at the first refresh after its end time.
- It is ongoing when `start <= now <= end`. With no start time, it starts at the beginning of its start date.
- Ongoing events get a tinted background and an "On now" label.

## Steps

### 1. `evenings.js:72-81`: normalise times and add the location

- Build both date-times with one small helper that treats a missing time as midnight: `DateTime.fromISO(date + 'T' + (time || '00:00:00'))`. Missing and 00:00 then mean the same everywhere, and the browser still receives the date. Without this, a missing time makes an invalid date, which reaches the browser as `null`.
- Add `location: evening.location?.trim() || null`.

### 2. `upcomingEvents.js`: end times and the ongoing flag

- Replace the `date >= today` filter with "has not ended", using the rules above. Keep the six-month limit on the start date, the sort by start date, and the limit of five.
- Return `{ ...event, ongoing }` rather than the original object. Don't change the input.
- Update the comment above the function.
- `date` and `enddate` are `dd/MM/yyyy`; times are `HH:mm:ss`. An event with an unreadable start date is still left out.

### 3. New `public/sessionSelection.js`

Move the selection logic out of `fetchSessions` (`public/index.js:131-159`) into pure functions:

- `isUntimed(session)`
- `selectSessions(evenings, now)`, returning `{ current, next }`. `current` is an array of 0 to 2 `{ session, next }` pairs, where `next` is that section's next session or null. The top-level `next` is the overall next session when `current` is empty, that session's `next` when there is one, and null when there are two.

Don't mutate the `evenings` argument; sort a copy. Get `DateTime` from the global with `const { DateTime } = luxon;`, as `public/index.js:9` does, because the browser has no luxon module to import. Use `now.hasSame(start, 'day')` for "today".

### 4. New `public/mergeEvents.js`

`mergeEvents(lists)` flattens the lists, drops duplicates, sorts by start date (stable) and keeps five. Two events are the same if name, date and start time all match: a joint event may have a separate copy, with its own ID, in each section. Treat a missing list as empty. Sort by turning `dd/MM/yyyy` into `yyyy-MM-dd`; no luxon needed.

### 5. View models

- `SessionViewModel.js`: change the constructor to take one object, as seven positional arguments are already too many. `public/index.js` is its only caller. Keep the existing fields and add `location`, `hasTime`, `section` (a `SectionViewModel` or null) and `nextTime` (text or null).
- `IndexViewModel.js`: replace `currentSession` and its setter with `currentSessions = ko.observable([])` and `setCurrentSessions`. Add `showingTwo = ko.computed(() => this.currentSessions().length > 1)`.
- `EventViewModel.js` and `EventListViewModel.addEvent`: add `endDate` and `ongoing`. Replace `formattedStartTime` and `formattedEndTime` with one computed `when`:
  - Start part: date and start time. End part: end date, only if it differs from the start date, and end time. Leave out whatever is missing, and join the two parts with ` - ` only if both have text.
  - Examples: `10/07/2026 18:00 - 20:00`, `10/07/2026 18:00 - 12/07/2026 14:00`, `10/07/2026`.
  - **This also fixes a bug.** The current code calls `.substring` on the time, and OSM sends `null` for some events (3 of 125 start times and 9 of 125 end times in the saved data). One such event in the list makes the whole load fail.

### 6. `public/index.js`

- `fetchSessions` (line 129): fetch, then return `selectSessions(...)` with `staleSince`.
- Add one function that turns a session into a `SessionViewModel` with its badges. It replaces the two copies at lines 177-206.
- `loadSessionData` (line 167): 
  - The sessions that decide the section are the current ones, or the next one if there are none.
  - For each distinct section ID among them, load the section and its events (using that session's `termId`), in parallel. Add every `staleSince` to `staleTimes`.
  - A failed request still fails the whole load, as now.
  - Upcoming events come from `mergeEvents`. Keep `eventlist` null when there are none, so the card stays hidden.
  - Header: with one section to show, its `SectionViewModel` as now. With two current sessions, `new SectionViewModel(groupName, '', 'Scouts', '/images/scouts-logo.png')`, using the first session's group name. Do this even if both sessions belong to the same section.
  - With two current sessions, set each one's `section` and `nextTime`. `nextTime` is `<date> <start time> - <title>`, or `<date> - <title>` if untimed. With no next session it is `New programme coming soon`, or null (line hidden) if any data is stale, because stale data can't show that.
  - `setNextSession` gets null, and `setShowNoNextSession` false, when two are showing.
  - Keep updating the view model only at the end, all at once.
- `reloadData` (lines 284-293): adapt to the new shape, and log every current title.

### 7. `public/index.html`

- Now section (lines 286-326): change `if`/`with: currentSession` to a `foreach: currentSessions` around the column, so each session gets its own `col-sm-6 col-lg-4 flex-grow-1`. Two sessions plus events then fill the same three columns as Now, Next and Events do today. 
- On the card, add `css: { compact: $parent.showingTwo }`. Check the binding context level when nesting.
- Above the card body, `<!-- ko if: section -->` a `card-header` with the section logo and name.
- Add the location line, the no-time text and the `nextTime` line. Add the location and no-time text to the Next card too (lines 330-368).
- Move the badge image's inline size (lines 316 and 358) to a `.badge-image` class, so that compact cards can override it.
- Header: hide the `h3` when `sectionName` is empty.
- Events (lines 390-405): use `when`, add `css: { 'ongoing-event': ongoing }`, and show the "On now" label if ongoing.
- CSS:
  - `.section-strip`: background `#00A794`, white text, logo about 2.5rem high. The section logos are white, so they're invisible on the card itself.
  - `.compact .badge-image` and `.compact .badge`: 25px. For the fallback `.badge`, also no padding, a 1px border and `font-size: 0`, because its text can't fit.
  - `.compact` description: `display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden`.
  - `.list-group-item.ongoing-event`: background `rgba(0, 167, 148, 0.18)` and a 4px `#00A794` left border.
  - `.on-now-label`: white on `#006F62`, small and rounded. **Don't use Bootstrap's `badge` class**: this page redefines `.badge` as a 100px blue circle.
  - `img.sectionLogo[src$="scouts-logo.png"] { padding: 1rem; }`. This file has no margin of its own, unlike the section logos.

### 8. Tests

- New `tests/sessionSelection.test.js`. Set `globalThis.luxon` before a dynamic import, as `tests/noticeboardStartup.test.js` does. Cover:
  - no session, one session, and two overlapping;
  - a handover, 17:00-18:15 and 18:00-20:00, at 17:30, 18:10 and 18:20;
  - three overlapping, limited to two;
  - an away session placed second even though it started first; left out when two are at the hut; shown when alone;
  - an untimed session at 08:00 and 23:00 on its day, and not on the day before or after;
  - untimed beside a running timed one, with the timed one first;
  - untimed beside one that ended 5 minutes ago (both show);
  - the grace period not applying while another timed session runs;
  - each current session getting its own section's next one;
  - the input array left unchanged.
- New `tests/mergeEvents.test.js`: order, limit, duplicates, missing list.
- New `tests/eventViewModel.test.js`: `when` for one day, several days, and null start time, end time and both. It needs a small fake `ko`, like the one in `tests/noticeboardStartup.test.js`.
- `tests/upcomingEvents.test.js`: add multi-day events (on the middle day, before and after the end on the last day), missing end date, missing end time, 00:00 end time, end not after start, and the `ongoing` flag before, during and after. The last existing test expects the original object back; change it to check that the input is unchanged and that the fields are copied.
- `tests/evenings.test.js`: null and empty times become midnight, and the location is passed through, with blank becoming null.
- `tests/noticeboardStartup.test.js`: move from `currentSession()` to `currentSessions()`. The value before a load is `[]`, and it's also `[]` when there is no current session. Add a second section to the fake server and test the two-session page: both cards, header logo and group name, no Next card or "Keep an eye open..." card, `nextTime` with and without a next session, `nextTime` hidden when stale, merged events, and the oldest stale time coming from the second section. Also test that an event with null times doesn't stop the board loading.

### 9. `README.md`

Add a short section on how the board chooses what to show, written for leaders: up to two sessions at once; one without a location counts as being at the hut and goes first; one without times shows all day until its times are set in OSM; events stay until they end.

## Decisions

Confirmed by the user:

- Two at once, never alternating.
- Badges at 25%, although they're hard to recognise at that size. Showing both sessions matters more.
- Two lines of description (46 of 75 saved sessions have one).
- Untimed sessions show all day, to highlight the mistake. Using the section's usual times was rejected for hiding it.
- No location means at the hut. A location is shown on the card and only breaks ties.
- Events don't become "Now" cards. They stay in the events list until over, highlighted while ongoing.
- With two sessions, the header shows the Scouts logo and group name.

- With two sessions, the Next card becomes one line on each session card. With one, it stays a full card.
- With two sessions, events from both sections are merged.

Design choices:

- **Selection stays in the browser**, in its own module. Moving it to the server would change the API for no benefit here.
- **The limit of five events is in both `upcomingEvents.js` and `mergeEvents.js`.** One runs on the server and the other in the browser, so a shared module isn't worth it.
- **No setting for the hut's name.** If a leader types it as a location, the session only loses its priority.

## Gotchas

- A session that starts and ends at the same time (19:00 to 19:00) is not treated as untimed. #34 covers that. Don't close #34.
- A future untimed session still sorts after timed ones, so a later timed session can be shown as next instead. That's existing behaviour, also in #34.
- While an untimed session is the only current one, the board shows that section's next session all day. Another section's meeting that evening appears once it starts.
- The `?now=` parameter must keep working for sessions and events.
- The kiosk's Chromium must be reloaded to pick up changes to the page; `scripts/update.sh` doesn't do that.

## Verification

1. `npm test`: everything passes.
2. Start the app and open these in a browser at 1920x1080 and 1280x720:
   - `/?now=2026-09-08T17:30`: one session, looking as it did before.
   - `/?now=2026-09-08T18:10`: two sessions side by side. The saved data has 17:00-18:15 and 18:00-20:00 on that date. Check the logos, names, "Next time" lines and header.
   - `/?now=2026-09-08T18:20`: only the second session.
3. The saved data has no untimed or overlapping away sessions. To check those, and an ongoing event, write a throwaway script outside the repo that calls `createApp({ createQueries })` with made-up data, and open the board on it. Include badges, a long description and an event with null times.
4. Ask the user to check the look before committing.
5. After release it needs the usual check on the Pi, then #7 can be closed.
