# Add a Diagnostics button to the board's settings (#29)

## Goal

Let someone at the board open `/diag.html` without knowing its address, and get back again. The board runs in Chromium's kiosk mode, which has no address bar or back button, so every page they can land on needs its own link to the board.

## Steps

### 1. The button: `public/index.html:345`

In the same `<div class="mt-2">` as the existing **Session summary** link, add a second link after it, with the same classes:

```html
<a class="btn btn-outline-secondary btn-sm" href="diag.html">Diagnostics</a>
```

No script and no `target`: it opens in the same window.

### 2. The way back: `admin/diag.html:77`

Directly above the `<h1>`, add:

```html
<p><a href="/">Back to noticeboard</a></p>
```

Directly below the `<h1>`, add:

```html
<p>This browser stays signed in until it is closed. On the noticeboard's own screen, restart the Pi when you have finished.</p>
```

### 3. The refused pages: `adminAccess.js:40-42` and `:60`

The 401 response is what people see after cancelling the password prompt. The 503 is what they see if the username and password aren't set up. Both are plain text now, so they can't hold a link.

Add a private function to `adminAccess.js`, and send both responses as `html` using it. Keep the wording, status codes and headers exactly as they are.

```js
// The board's browser has no back button, so these pages need their own way back
const refusedPage = message => `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Diagnostics - OSM Noticeboard</title>
</head>
<body style="font-family: Arial, sans-serif; max-width: 800px; margin: 20px auto; padding: 20px;">
    <p>${message}</p>
    <p><a href="/">Back to noticeboard</a></p>
</body>
</html>
`;
```

`message` is only ever one of the two fixed strings, so it needs no escaping. Never pass it anything from the request.

### 4. Tests

- `tests/vendorAssets.test.js:59`, the test that the board and session summary link to each other: also assert that the board's links include `${origin}diag.html`. Don't fetch it there, because that test's server doesn't have the route.
- `tests/createApp.test.js`, near line 115: add a test that `/diag.html` contains `href="/"` in each of these cases. Check the status and that `content-type` is HTML too.
  - 200, signed in with `AUTH`
  - 401, without credentials
  - 503, with `adminUsername` and `adminPassword` undefined
- `tests/adminAccess.test.js` should pass unchanged. If it doesn't, the wording, status or headers have changed by mistake.

### 5. Docs: `README.md`

In "The diagnostics page" (line 58), add:

- The board's settings panel (top right) has a **Diagnostics** link, and the page links back to the board.
- The browser stays signed in until it is closed, so after using the page on the board's own screen, reboot the Pi or run `systemctl --user restart osm-noticeboard-kiosk`. Otherwise anyone at the board can open the page without the password.

## Decisions and rejected alternatives

- **A link styled as a button, not a `<button>` with a script.** It matches the Session summary link beside it.
- **`href="/"` for the way back.** `requireAdmin` also guards `/api/diagnostics`, where a relative `./` would point to the wrong place. It also leaves out any `?now=`, so people always return to the live board.
- **HTML for every refusal, including the API's.** The only caller of the API is `diag.html`, which reads the status and not the body, so there is no need to vary the format.
- **The page is built in `adminAccess.js`, not a separate file or template.** It is two short messages used in one place.
- **Staying signed in is explained, not prevented.** Basic authentication has no reliable way to sign out. Replacing it with a login form and sessions is much more than this issue needs. The destructive buttons still ask for confirmation.
- **No new packages and no structural changes.**

## Gotchas

- `diag.html` is in `admin/`, not `public/`, so that `express.static` can't serve it without the login. Leave it there.
- The Settings button is invisible until the mouse is over the top right corner.
- `public/dev.html` is a separate page and doesn't need the button.
- Not yet tried: how Chromium's password prompt looks and behaves in kiosk mode on the Pi. It is in the Pi check below.

## Verification

Automated: `npm test` passes. There were 324 tests before this change.

In a browser, by impl-osm if it can, with `ADMIN_USERNAME` and `ADMIN_PASSWORD` set to throwaway values as the README describes and `npm run start`:

1. On the board, open Settings. **Session summary** and **Diagnostics** sit neatly in the panel.
2. The Diagnostics link's address is `/diag.html`.
3. Restart without the two variables and press **Diagnostics**. The "not set up" page appears, and its link returns to the board.

By the user before committing, because browser automation can't use the password prompt:

1. With the variables set, press **Diagnostics** and cancel the prompt. The page says a username and password are needed, and its link returns to the board.
2. Press **Diagnostics** again and sign in. The diagnostics load, and **Back to noticeboard** returns to the board.

Don't press the other buttons on the diagnostics page: they delete the token, API state or cache.

On the Pi, after `scripts/update.sh` and a reload of the kiosk page: repeat the user's two steps on the board's own screen, then reboot and check that the password is asked for again.

Use `Refs #29` in the commit message, so the issue stays open until the Pi check. Leave `Plans/34-session-time-problems.md` out of the commit: it is for a closed issue. Ask the user before pushing, because `scripts/update.sh` installs everything that has been pushed.
