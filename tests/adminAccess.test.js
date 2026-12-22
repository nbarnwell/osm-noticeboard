import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { requireAdmin } from '../adminAccess.js';
import { handleError } from '../errorHandler.js';

const CONFIGURED = { username: 'keeper', password: 'long-password' };

const basic = text => `Basic ${Buffer.from(text, 'utf8').toString('base64')}`;
const GOOD = basic('keeper:long-password');

// Serves GET and POST at /admin/thing behind the check, and returns the URL
async function serve(t, settings = CONFIGURED) {
    const warnLog = t.mock.method(console, 'warn', () => {});
    const route = t.mock.fn((req, res) => res.send('ok'));

    const app = express();
    app.use('/admin', requireAdmin(settings));
    app.get('/admin/thing', route);
    app.post('/admin/thing', route);
    app.use(handleError);

    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });

    const origin = `http://127.0.0.1:${server.address().port}`;
    return { url: `${origin}/admin/thing`, origin, route, warnLog };
}

const get = (url, authorization) =>
    fetch(url, { headers: authorization === undefined ? {} : { Authorization: authorization } });

test('a request with no credentials is challenged and not logged', async (t) => {
    const { url, route, warnLog } = await serve(t);

    const response = await get(url);

    assert.equal(response.status, 401);
    assert.match(response.headers.get('www-authenticate'), /^Basic/);
    assert.equal(route.mock.callCount(), 0);
    assert.equal(warnLog.mock.callCount(), 0);
});

test('the right username and password are let through, uncached', async (t) => {
    const { url } = await serve(t);

    const response = await get(url, GOOD);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
});

for (const [name, password] of [['a colon', 'one:two'], ['a non-ASCII character', 'pässword']]) {
    test(`a password containing ${name} works`, async (t) => {
        const { url } = await serve(t, { username: 'keeper', password });

        const response = await get(url, basic(`keeper:${password}`));

        assert.equal(response.status, 200);
    });
}

for (const [name, credentials] of [['username', 'someone:long-password'], ['password', 'keeper:guess']]) {
    test(`a wrong ${name} is refused`, async (t) => {
        const { url, route } = await serve(t);

        const response = await get(url, basic(credentials));

        assert.equal(response.status, 401);
        assert.equal(route.mock.callCount(), 0);
    });
}

for (const header of ['Bearer abc', 'Basic', 'Basic !!!', basic('no-colon')]) {
    test(`the malformed header "${header}" is refused`, async (t) => {
        const { url, route } = await serve(t);

        const response = await get(url, header);

        assert.equal(response.status, 401);
        assert.equal(route.mock.callCount(), 0);
    });
}

const INCOMPLETE = {
    'no username': { password: 'long-password' },
    'no password': { username: 'keeper' },
    'an empty username': { username: '', password: 'long-password' },
    'an empty password': { username: 'keeper', password: '' }
};

for (const [name, settings] of Object.entries(INCOMPLETE)) {
    test(`with ${name} set, the page is unavailable`, async (t) => {
        const { url, route } = await serve(t, settings);

        for (const authorization of [undefined, basic(':'), GOOD]) {
            const response = await get(url, authorization);

            assert.equal(response.status, 503);
            assert.match(await response.text(), /ADMIN_USERNAME and ADMIN_PASSWORD/);
        }
        assert.equal(route.mock.callCount(), 0);
    });
}

test('a wrong password is logged with the path but without what was supplied', async (t) => {
    const { url, warnLog } = await serve(t);
    const header = basic('intruder:hunter2');

    await get(url, header);

    assert.equal(warnLog.mock.callCount(), 1);
    const logged = warnLog.mock.calls[0].arguments.join(' ');
    assert.equal(logged, 'GET /admin/thing refused: wrong username or password');
    for (const secret of ['intruder', 'hunter2', header.split(' ')[1]]) {
        assert.ok(!logged.includes(secret));
    }
});

const POSTS = [
    ['no Origin', () => undefined, 200],
    ['the server\'s own Origin', server => server, 200],
    ['another site\'s Origin', () => 'http://evil.example', 403],
    ['a different port in Origin', () => 'http://127.0.0.1:1', 403],
    ['a null Origin', () => 'null', 403]
];

for (const [name, originFor, expected] of POSTS) {
    test(`a POST with ${name} gets ${expected}`, async (t) => {
        const { url, origin, route } = await serve(t);
        const headers = { Authorization: GOOD };
        if (originFor(origin) !== undefined) headers.Origin = originFor(origin);

        const response = await fetch(url, { method: 'POST', headers });

        assert.equal(response.status, expected);
        assert.equal(route.mock.callCount(), expected === 200 ? 1 : 0);
    });
}

test('a GET from another site is allowed', async (t) => {
    const { url } = await serve(t);

    const response = await fetch(url, {
        headers: { Authorization: GOOD, Origin: 'http://evil.example' }
    });

    assert.equal(response.status, 200);
});
