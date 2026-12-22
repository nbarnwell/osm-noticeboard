# Work in progress

Maintained by the wip skill. This is a snapshot of unfinished work, not an issue tracker.

## Show the next session even when its term hasn't started
- **Type:** Bug
- **Source:** GitHub #33
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/33-next-session-across-terms.md
- **Updated:** 2026-12-22
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there and check the board shows a next session, then close the issue. Same visit as #21 and #31.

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

## Show a friendly message when there is no next session
- **Type:** Feature
- **Source:** GitHub #24
- **Status:** Blocked
- **Branch:** main
- **Plan:** Plans/24-no-next-session-message.md
- **Updated:** 2026-12-22
- **Next:** Needs someone at the Pi. Run `scripts/update.sh` there, reload the kiosk page or reboot (the script doesn't restart Chromium), check the board, then close the issue. Same visit as #21, #31 and #33.
