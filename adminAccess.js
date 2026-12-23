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

// Returns Express middleware that only lets the administrator through
export function requireAdmin({ username, password }) {
    return (req, res, next) => {
        res.set('Cache-Control', 'no-store');

        if (!username || !password) {
            return res.status(503).type('html').send(refusedPage(
                'This page is unavailable because its username and password are not set up. '
                + 'Set ADMIN_USERNAME and ADMIN_PASSWORD on the server, then restart the noticeboard.'));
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
        res.status(401).type('html').send(refusedPage('A username and password are needed to see this page.'));
    };
}
