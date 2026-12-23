# Work in progress

Maintained by the wip skill. This is a snapshot of unfinished work, not an issue tracker.

## Get section names from a request OSM still accepts
- **Type:** Bug
- **Source:** GitHub #37
- **Status:** Blocked
- **Priority:** Top priority (user's decision)
- **Branch:** main
- **Plan:** Plans/37-section-names.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, reload the kiosk page, check the board shows the right names with no warning bar, then close the issue. Don't clear the Pi's cache before the update. Same visit as #35.

## Make the board work when it starts without an internet connection
- **Type:** Bug
- **Source:** GitHub #35
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/35-offline-start.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there while online, reload the kiosk page, then disconnect the network and reboot. Check the programme and warning bar show, then close the issue.

## Show saved data sooner when OSM can't be reached
- **Type:** Bug
- **Source:** GitHub #36
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/36-faster-saved-data.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, reload the kiosk page, check the board shows with no warning bar, then close the issue. Same visit as #35 and #37.

## Show the next session even when its term hasn't started
- **Type:** Bug
- **Source:** GitHub #33
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/33-next-session-across-terms.md
- **Updated:** 2026-12-22
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there and check the board shows a next session, then close the issue. Same visit as #21 and #31.

## Fix uneven space around the logos in the header
- **Type:** Bug
- **Source:** GitHub #38
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/38-header-logo-spacing.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, reload the kiosk page, check the header logos, then close the issue. Same visit as the other Pi checks.

## Delete old saved OSM responses automatically
- **Type:** Quality
- **Source:** GitHub #1
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/1-cache-cleanup.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, check the board loads, then close the issue. Same visit as the other Pi checks.

## Stop packages running their own code during install
- **Type:** Quality
- **Source:** GitHub #21
- **Status:** Blocked
- **Branch:** main
- **Updated:** 2026-12-22
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there and check the board starts, then close the issue. Everything is pushed.

## Fix the vulnerabilities reported by npm audit
- **Type:** Quality
- **Source:** GitHub #31
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/31-fix-audit-vulnerabilities.md
- **Updated:** 2026-12-22
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there and check the board starts and shows events, then close the issue. Same visit as #21.

## Require a username and password for the diagnostics page
- **Type:** Quality
- **Source:** GitHub #27
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/27-admin-password.md
- **Updated:** 2026-12-22
- **Next:** Needs someone at the Pi. Add `ADMIN_USERNAME` and `ADMIN_PASSWORD` to `~/osm-noticeboard.env`, run `scripts/update.sh`, check the board and `/diag.html` from another device, then close the issue. Same visit as #21, #31, #33 and #24.

## Warn on the board when OSM data is out of date
- **Type:** Quality
- **Source:** GitHub #20
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/20-stale-data-warning.md
- **Updated:** 2026-12-22
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, reload the kiosk page and check the board starts with no warning bar, then close the issue. Same visit as #21, #24, #27, #31 and #33.

## Remove packages we don't need
- **Type:** Quality
- **Source:** GitHub #25
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/25-remove-unused-packages.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, check it shows no deprecation warnings and the board loads, then close the issue.

## Remove the overscan settings from the diagnostics page
- **Type:** Quality
- **Source:** GitHub #28
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/28-remove-diag-overscan.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, check `/diag.html` has no overscan section, then close the issue. Same visit as #27.

## Split app.js into route files
- **Type:** Quality
- **Source:** GitHub #3
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/3-split-app-js.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, check the board and `/diag.html` load, then close the issue. Same visit as the other Pi checks.

## Move to Express 5
- **Type:** Quality
- **Source:** GitHub #32
- **Status:** Blocked
- **Plan:** Plans/32-express-5.md
- **Updated:** 2026-12-23
- **Next:** On hold (user's decision) until Express 5.3.0 has been out for longer. Before starting, check for newer releases and advisories, then update the plan.

## Show up to two sessions at once, and keep ongoing events listed
- **Type:** Feature
- **Source:** GitHub #7
- **Status:** Blocked
- **Priority:** Ahead of quality work (user's decision)
- **Branch:** main
- **Plan:** Plans/7-two-current-sessions.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, reload the kiosk page, check the board loads and looks right, then close the issue. Same visit as the other Pi checks.

## Show a friendly message when there is no next session
- **Type:** Feature
- **Source:** GitHub #24
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/24-no-next-session-message.md
- **Updated:** 2026-12-22
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, reload the kiosk page or reboot (the script doesn't restart Chromium), check the board, then close the issue. Same visit as #21, #31 and #33.

## Add a Diagnostics button to the board's settings
- **Type:** Feature
- **Source:** GitHub #29
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/29-diagnostics-button.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, reload the kiosk page, check cancelling and signing in from the Diagnostics button on the board's own screen, then reboot and check the password is asked for again. Then close the issue. Same visit as the other Pi checks.

## Add a page summarising every section's sessions
- **Type:** Feature
- **Source:** GitHub #39
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/39-session-summary-page.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, open `/sessions.html` from a phone on the hut's network, check the board still loads, then close the issue. Same visit as the other Pi checks.

## Upload background photos from the diagnostics page
- **Type:** Feature
- **Source:** GitHub #26
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/26-upload-backgrounds.md
- **Updated:** 2026-12-23
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, upload a photo from a phone at `/diag.html`, reload the kiosk page, check it can appear on the board, then close the issue. Same visit as the other Pi checks.
