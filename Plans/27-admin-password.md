# Require a username and password for the diagnostics page (GitHub #27)

## Goal

Anyone who can reach the noticeboard on the network can open `/diag.html` and delete the OSM token, reset the API state or clear the cache. Protect that page and everything under `/api/diagnostics` with HTTP Basic authentication. The board itself must stay open, so that kiosk mode starts without a prompt.

## Before starting

- Get the user's explicit go-ahead for this plan.
- `git status` should show nothing except files under `Plans/`. If anything else has changed, stop and ask.
- If the code doesn't match this plan, stop and message the planning session rather than choosing another approach.

## Steps

### 1. Add `adminAccess.js` in the repo root

```js
import { createHash, timingSafeEqual } from 'crypto';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Hashing first gives timingSafeEqual the equal lengths it needs
function matches(supplied, expected) {
    const hash = text => createHash('sha256').update(text).digest();
    return timingSafeEqual(hash(supplied), hash(expected));
}

function readCredentials(header) {
    const encoded = /^Basic +([A-Za-z0-9+/]+=*)$/i.exec(header ?? '')?.[1];
    if (!encoded) return null;

    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const colon = decoded.indexOf(':');
    if (colon === -1) return null;

    return { username: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

// Browsers send Origin with every cross-site POST. Tools such as curl leave it out.
function isFromAnotherSite(req) {
    const origin = req.get('Origin');
    if (origin === undefined) return false;

    try {
        return new URL(origin).host !== req.get('Host')?.toLowerCase();
    } catch {
        return true; // Origin can be the word "null", which isn't a URL
    }
}

// Returns Express middleware that only lets the administrator through
export function requireAdmin({ username, password }) {
    return (req, res, next) => {
        res.set('Cache-Control', 'no-store');

        if (!username || !password) {
            return res.status(503).type('text').send(
                'This page is unavailable because its username and password are not set up. '
                + 'Set ADMIN_USERNAME and ADMIN_PASSWORD on the server, then restart the noticeboard.');
        }

        // Browsers resend Basic credentials by themselves, so another site could use them
        if (!SAFE_METHODS.has(req.method) && isFromAnotherSite(req)) {
            return next({ status: 403, message: 'Requests from other websites are not allowed' });
        }

        const supplied = readCredentials(req.get('Authorization'));
        if (supplied) {
            const usernameMatches = matches(supplied.username, username);
            const passwordMatches = matches(supplied.password, password);
            if (usernameMatches && passwordMatches) return next();

            console.warn(`${req.method} ${req.baseUrl}${req.path} refused: wrong username or password`);
        }

        res.set('WWW-Authenticate', 'Basic realm="Noticeboard diagnostics", charset="UTF-8"');
        res.status(401).type('text').send('A username and password are needed to see this page.');
    };
}
```

The `console.warn` needs `req.baseUrl` because `app.use` strips the mount path from `req.path`.

### 2. Move the page out of `public/`

`git mv public/diag.html admin/diag.html`, with no changes to its content. `express.static` can then never serve it, whatever the URL looks like.

### 3. Wire it up in `app.js`

- Import `requireAdmin` from `./adminAccess.js`, next to the `errorHandler.js` import (line 11).
- After `app.use(cookieParser());` (line 70), add:

```js
const adminOnly = requireAdmin({
    username: process.env.ADMIN_USERNAME,
    password: process.env.ADMIN_PASSWORD
});

if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
    console.warn('The diagnostics page is unavailable: set ADMIN_USERNAME and ADMIN_PASSWORD to use it');
}

// Kept outside public/ so that express.static can't serve it without the check
app.get('/diag.html', adminOnly, (req, res) => {
    res.sendFile(path.join(__dirname, 'admin', 'diag.html'));
});

app.use('/api/diagnostics', adminOnly);
```

The `app.use` line must stay above the `/api/diagnostics` routes (lines 162 to 205). Don't change those routes.

### 4. Add `tests/adminAccess.test.js`

Follow the style of `tests/errorHandler.test.js`: a real Express app on port 0 at `127.0.0.1`, closed in `t.after`, with `console.warn` mocked. Mount `requireAdmin` with `app.use('/admin', ...)`, add GET and POST routes under it that return 200, and register `handleError` last. Cover:

| Case | Expected |
| --- | --- |
| No credentials | 401, `WWW-Authenticate` starts with `Basic`, nothing logged |
| Correct username and password | 200, `Cache-Control: no-store` |
| Password containing a colon | 200 |
| Password containing a non-ASCII character, sent as UTF-8 | 200 |
| Wrong username only; wrong password only | 401 |
| Malformed headers: `Bearer abc`, `Basic`, `Basic !!!`, and base64 with no colon | 401 |
| Username missing, password missing, or either an empty string, even when sending blank credentials | 503, and the body names both settings |
| Wrong password | Logged with the full path (`/admin/...`), and the log contains neither the supplied username nor password |
| POST, correct credentials, no `Origin` | 200 |
| POST, correct credentials, `Origin` matching the server's address | 200 |
| POST, correct credentials, `Origin: http://evil.example` | 403, route not run |
| POST, correct credentials, same host but a different port in `Origin` | 403 |
| POST, correct credentials, `Origin: null` | 403 |
| GET, correct credentials, `Origin: http://evil.example` | 200 |

Node's `fetch` allows `Origin` and `Authorization` to be set. Build credentials with `Buffer.from('user:pass', 'utf8').toString('base64')`.

### 5. Update `README.md`

- **Development setup:** after line 7, add an optional step: create `ADMIN_USERNAME` and `ADMIN_PASSWORD` to use `/diag.html`.
- **New section, "The diagnostics page",** after "When Online Scout Manager is unavailable" (line 18). Say that:
  - `/diag.html` shows the state of the OSM connection and can delete the token, reset the API state and clear the cache.
  - It needs the username and password in `ADMIN_USERNAME` and `ADMIN_PASSWORD`. Without both, the page is unavailable but the board still works.
  - Changing them needs a restart: `sudo systemctl restart osm-noticeboard` on the Pi.
  - The noticeboard uses plain HTTP, so someone capturing network traffic could read the password. Use a long one that isn't used anywhere else.
  - Letters, digits and hyphens are safest, because the env file treats some other characters specially. The username can't contain a colon.
- **Updating an existing installation:** after the paragraph ending on line 36, say that installations from before this change need the two settings added to `~/osm-noticeboard.env`, or the diagnostics page will be unavailable.
- **Env file example (lines 107 to 109):** add `ADMIN_USERNAME=choose-a-username` and `ADMIN_PASSWORD=choose-a-long-password`. Change line 102 to "Create an .env file for the OSM API credentials and other settings".
- **Permissions (line 112):** the file now holds a password, so replace the check with `chmod 600 ~/osm-noticeboard.env`. systemd reads `EnvironmentFile` as root, so the service still works.

### 6. Verify, then stop

Run the checks below, set the `Plans/WIP.md` entry to `Awaiting verification`, and ask the user to verify. Commit only when the user says so, with the git-commit skill, referring to #27. Don't close the issue: it stays open until the Pi has been updated.

## Decisions

- **Basic authentication using Node's `crypto`, no new package.** Set by the issue. OAuth, multiple users and a login page are out of scope.
- **Move the page rather than put a check in front of `express.static`.** A check on the path would have to recognise every spelling of the URL that static decodes, such as `/diag%2Ehtml`. With the file moved, unusual spellings are a 404.
- **`Origin` rather than `Sec-Fetch-Site`.** Browsers leave `Sec-Fetch-Site` out over plain HTTP, except on localhost, so it wouldn't protect the board on the network.
- **A missing `Origin` is allowed,** so `curl` works. It still needs the credentials.
- **503 when the settings are missing.** The response is sent directly because `handleError` hides the messages of 5xx errors.
- **`/dev.html` stays open.** It only calls GET endpoints that are open anyway, so protecting the page alone would achieve nothing.
- **`DELETE /api/cache` needs nothing.** The issue lists it, but it was removed in 0f08455.
- **No limit on password attempts.** A long password is enough for a noticeboard on a local network.
- **The diagnostics routes stay in `app.js`.** Splitting that file up is #3.
- **The refusal pages are plain text.** #29 adds a link back to the board.

## Gotchas

- `app.js` starts listening on port 3000 when imported, so tests can't import it. The wiring is checked by hand below.
- Don't press the diagnostics buttons or POST to the real endpoints with valid credentials during automated checks: they delete the real token, API state or cache.
- Never log the `Authorization` header or either setting.

## Verification

Run `npm test`: everything should pass.

Then start the app with throwaway values for `ADMIN_USERNAME` and `ADMIN_PASSWORD` set in that shell only. If port 3000 is already in use, ask the user rather than stopping the other process. Check with `curl -i`:

| Request | Expected |
| --- | --- |
| `/` and `/api/version` | 200, no credentials needed |
| `/diag.html`, `/DIAG.html`, `/diag.html/` | 401 |
| `/diag%2Ehtml`, `//diag.html`, `/admin/diag.html` (add `--path-as-is`) | 404 |
| `/api/diagnostics`, `/API/Diagnostics/` | 401 |
| POST to each of `/api/diagnostics/reset-api-state`, `/delete-token` and `/clear-cache`, no credentials | 401 |
| `/diag.html` and `/api/diagnostics` with `-u user:password` | 200 |
| POST `/api/diagnostics/clear-cache` with `-u` and `-H "Origin: http://evil.example"` | 403 |

Restart without the two settings: `/diag.html` should give 503 with the explanation, the log should carry the startup warning, and `/` should still give 200.

For the user to check in a browser:

1. The board opens without a prompt.
2. `/diag.html` asks for the username and password, and refuses wrong ones.
3. With the right ones, the page loads and shows the diagnostics without asking again.
4. "Reset API State" works, which shows that the browser's own `Origin` is accepted.

On the Pi, add the two settings to `~/osm-noticeboard.env` before running `scripts/update.sh`, which restarts the service. Then check the board and `/diag.html` from another device.
