# Remove the overscan settings from the diagnostics page (#28)

**Goal:** Remove the overscan form from `/diag.html`. The settings are saved in the browser they're changed in, so changing them there from another device does nothing to the board. The board's own settings dialog stays.

## Steps
Only `admin/diag.html` changes. Work from the bottom up so the line numbers stay correct.
1. Delete lines 126-149: `loadOverscanSettings()`, `saveOverscanSettings()`, the `load` listener and the blank line after it. `escapeHtml()` becomes the first function in the script.
2. Delete lines 107-124: the `<div class="overscan-settings">` block and the blank line after it.
3. Delete lines 74-90: the three `.overscan-settings` style rules. Keep the `button` rules above them, as the other buttons use them.

## Decisions
- Leave `public/index.html` alone. It has its own form, functions and `localStorage` keys, and shares no code with this page.
- Don't clear the `overscan-*` keys from `localStorage`: the board uses them.
- Don't add a note or link in place of the form. #29 covers links between the two pages.
- No new automated test: this only deletes static markup, and a test that it's absent would add little.
- No README change: it doesn't mention these settings on the diagnostics page.

## Watch out for
- The page is in `admin/`, not `public/` as the issue says. It moved in #27.
- `/diag.html` needs `ADMIN_USERNAME` and `ADMIN_PASSWORD` set on the server. The user signs in; never handle their password.
- Don't click Reset API State, Delete OSM Token or Clear Cache during testing. They change real data and open dialogs that block browser automation.

## Checks
1. `npm test` passes, and searching `admin/` for "overscan" (ignoring case) finds nothing.
2. In the browser, open the board's settings dialog and note the four values. Change Top to a different value, save and reload: the new value is kept and the layout moves.
3. Open `/diag.html` in the same browser (the user signs in). There is no overscan section, the token and API state boxes load, Refresh works, the four buttons look the same as before, and the console has no errors.
4. Return to the board: the Top value from check 2 is still there. Put the original value back.

## Finishing
- impl-osm reports the changes and results to plan-osm, then stops for the user to check. Commit with the git-commit skill, referencing #28, only once the user says so.
