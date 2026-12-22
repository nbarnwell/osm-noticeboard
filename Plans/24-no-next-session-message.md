# Show a friendly message when there is no next session (GitHub #24)

## Goal

When OSM has no next session to show, the board has a gap, or is blank, and looks broken. Show a friendly message where the "Next time" card would be, so families know the programme is on its way.

## Required behaviour

After a load succeeds and there is no next session, show a card with this exact wording:

- Heading: `Keep an eye open...`
- Text: `A fresh new programme is being prepared - check here or on Online Scout Manager for updates!`

| State | Message shown? |
|---|---|
| Nothing running, no next session in any section | Yes, on its own |
| Session running (or in its 15 minutes' grace), its section has no next session | Yes, beside the "Now" card (user's decision) |
| There is a next session | No |
| First load still running, or failed | No |
| A later refresh fails | Unchanged from the last successful load |

The message goes away at the first refresh that finds a next session, without a page reload.

## Steps

### 1. `public/IndexViewModel.js:10-15`: add an observable

```js
// Stays false until a load succeeds, so the message can't show while loading or after a failure
this.showNoNextSession = ko.observable(false);
```

Add a setter in the style of the others, with a JSDoc comment:

```js
setShowNoNextSession(show) {
    this.showNoNextSession(show);
}
```

### 2. `public/index.js:201-205`: set it with the other values

In the block at the end of `loadSessionData` that updates the view model all at once, after `setNextSession`:

```js
viewModel.setShowNoNextSession(nextSessionViewModel === null);
```

Don't set it any earlier. This block is only reached once every request has succeeded.

### 3. `public/index.html:358`: add the card

Put it between the end of the "Next Section" block (`<!-- /ko -->`, line 358) and `<!-- ko if: upcomingEvents -->` (line 360):

```html
<!-- ko if: showNoNextSession -->
<!-- No Next Session Section -->
<div class="col-sm-6 col-lg-4 flex-grow-1">
    <div class="card shadow-sm">
        <div class="card-body">
            <h3 class="card-title text-success">Keep an eye open...</h3>
            <p class="card-text">A fresh new programme is being prepared - check here or on Online Scout Manager for updates!</p>
        </div>
    </div>
</div>
<!-- /ko -->
```

It uses the same column classes as the other cards, so it fills the row when it is alone and sits beside the others when it isn't. No new CSS is needed.

### 4. `tests/noticeboardStartup.test.js`: add page tests

Use the existing `setup`, `refresh`, `sessionBetween`, `nextTerm` and `page.evenings`. Check `page.viewModel.showNoNextSession()`:

1. `page.evenings = []`: true, with no current or next session, and the "Loaded" time is set.
2. The default evenings (one running session, nothing after it): true, and the running session is still current.
3. `[session, nextTerm]`: false. (`nextTerm` spreads `session`, so it is in the same section.)
4. `[nextTerm]`: false.
5. First load fails (`page.failing['/api/evenings'] = 'http'`): false.
6. Before the first load finishes: false. Call `onContentLoaded()` without awaiting it, check, then await it.
7. Starts with `[]`, then `page.evenings = [nextTerm]` and `refresh(t)`: goes from true to false, and `nextSession()` is set.
8. Starts with `[]`, then a refresh fails: still true.

The fake server has no reply for `nextTerm`'s events (`/api/sections/7/terms/4/events`), but an existing test loads `nextTerm` without trouble, so check how that behaves before adding one.

These tests don't render `index.html`, so the markup and wording are checked by hand.

## Decisions and rejected alternatives

- **Also show it beside a running session** (user's decision). "Next session" there means the running session's own section, as it does today. So the message can show even if another section has sessions coming up. The user was told this. Don't add a check across sections.
- **An explicit observable**, rather than `nextSession() === null` in the HTML. That would work only because the value is `undefined` before the first load and `null` after, which is easy to break by accident.
- **Set directly, not a `ko.computed`.** It changes only when a load succeeds, at the same point as the values it depends on.
- **Browser only.** The server already returns everything needed, so there is no API change.
- **Wording in the HTML**, like the other card headings. It isn't configurable because nobody has asked for that.
- **No section logo or name when nothing is running.** No section applies, and the header is already empty in that case.

## Gotchas

- #20 (message when OSM data is stale or unavailable) isn't built. Until it is, a failed first load still shows an empty board, and saved data counts as a successful load. Don't start on #20 here.
- `evenings.js` treats a programme response without a list of items as an empty term. If OSM sent one by mistake, the message would show until a later refresh got a proper response. Accepted.
- Only the clock, "Loaded" time, version and background are outside the card row, and they need no change.

## Verification

Automated: `npm test` passes, including the 76 tests that existed before.

Manual, by the user, with `npm run start`:

1. Open `/?now=2028-01-01T19:00:00`, which should be after everything in OSM. The message shows on its own, with the exact wording above. The clock, "Loaded" time, version and background all show.
2. In the browser console on that page, run `history.replaceState(null, '', '/?now=2026-12-01T17:30:00')`, then click the "Loaded" time. The programme replaces the message without a page reload.
3. Open a time during the last session that a section has in OSM. The message shows beside the "Now" card. `/?now=2026-12-17T17:30:00` works if that section has nothing in OSM for next term. Otherwise use the time of its last session next term.
4. Open `/?now=2026-12-01T17:30:00`, in the middle of term. There is no message.
5. In the browser's developer tools, block requests to `/api/evenings`, then reload. There is no message.

After pushing, run `~/osm-noticeboard/scripts/update.sh` on the Pi, then reload the kiosk page or reboot, because the script doesn't restart Chromium and this change is in the page itself. The user can't get to the Pi at the moment, so this joins the visit for #21, #31 and #33.

Use `Refs #24` in the commit message, not `Fixes`, so that the issue stays open until the Pi check.
