import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../createApp.js';

const ADMIN = { adminUsername: 'keeper', adminPassword: 'long-password' };
const AUTH = { Authorization: `Basic ${Buffer.from('keeper:long-password').toString('base64')}` };

const TERMS = [{ id: 7, startDate: '2026-09-01' }];
const RAW_TERMS = { 1: [{ termid: '7' }] };

function fakeQueries(overrides = {}) {
    return {
        staleSince: null,
        getTerms: async () => TERMS,
        getTermsRaw: async () => RAW_TERMS,
        getSections: async () => [{ id: 2, name: 'Cubs', group: 'First' }],
        getSectionNames: async () => [],
        getEvents: async () => ({ items: [] }),
        ...overrides
    };
}

function fakeState(t, token = 'abcdefghijklmnop') {
    return {
        getToken: t.mock.fn(async () => token && { token }),
        getApiState: t.mock.fn(async () => ({ blocked: false })),
        clearApiState: t.mock.fn(async () => {}),
        clearToken: t.mock.fn(async () => {})
    };
}

function folder(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

// Serves the whole app with fake data, state and cache folder, and returns its address
async function serve(t, options = {}) {
    for (const method of ['log', 'warn', 'error']) t.mock.method(console, method, () => {});

    const state = options.state ?? fakeState(t);
    const cacheDir = folder(t);
    const createQueries = t.mock.fn(options.createQueries ?? (() => fakeQueries()));
    const app = createApp({ ...ADMIN, ...options, state, cacheDir, createQueries });

    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });

    const origin = `http://127.0.0.1:${server.address().port}`;
    return { origin, state, cacheDir, createQueries };
}

for (const page of ['/api/diagnostics', '/diag.html']) {
    test(`${page} needs the admin credentials`, async (t) => {
        const { origin } = await serve(t);

        assert.equal((await fetch(origin + page)).status, 401);
        assert.equal((await fetch(origin + page, { headers: AUTH })).status, 200);
    });
}

const POSTS = [
    ['reset-api-state', 'clearApiState', { message: 'API state reset successfully' }],
    ['delete-token', 'clearToken', { message: 'Token deleted successfully' }],
    ['clear-cache', undefined, { message: 'Cache cleared successfully', filesDeleted: 1 }]
];

for (const [action, stateCall, expected] of POSTS) {
    test(`${action} acts only with the admin credentials`, async (t) => {
        const { origin, state, cacheDir } = await serve(t);
        const cacheFile = path.join(cacheDir, 'saved.json');
        fs.writeFileSync(cacheFile, '{}');
        const url = `${origin}/api/diagnostics/${action}`;

        const refused = await fetch(url, { method: 'POST' });

        assert.equal(refused.status, 401);
        assert.equal(state.clearApiState.mock.callCount(), 0);
        assert.equal(state.clearToken.mock.callCount(), 0);
        assert.ok(fs.existsSync(cacheFile));

        const allowed = await fetch(url, { method: 'POST', headers: AUTH });

        assert.equal(allowed.status, 200);
        assert.deepEqual(await allowed.json(), expected);
        if (stateCall) assert.equal(state[stateCall].mock.callCount(), 1);
        assert.equal(fs.existsSync(cacheFile), action !== 'clear-cache');
    });
}

test('diagnostics shows only the start of the token', async (t) => {
    const { origin } = await serve(t);

    const response = await fetch(`${origin}/api/diagnostics`, { headers: AUTH });

    assert.deepEqual(await response.json(), { token: 'abcde', apiState: { blocked: false } });
});

test('diagnostics shows a null token when there is none', async (t) => {
    const { origin } = await serve(t, { state: fakeState(t, null) });

    const response = await fetch(`${origin}/api/diagnostics`, { headers: AUTH });

    assert.equal((await response.json()).token, null);
});

test('without admin credentials the diagnostics page is unavailable but the board works', async (t) => {
    const { origin } = await serve(t, { adminUsername: undefined, adminPassword: undefined });

    assert.equal((await fetch(`${origin}/diag.html`)).status, 503);
    assert.equal((await fetch(`${origin}/api/version`)).status, 200);
});

const DIAG_PAGE_CASES = [
    ['signed in', 200, {}, AUTH],
    ['without credentials', 401, {}, {}],
    ['when no credentials are set up', 503, { adminUsername: undefined, adminPassword: undefined }, {}]
];

for (const [when, status, options, headers] of DIAG_PAGE_CASES) {
    test(`/diag.html links back to the board ${when}`, async (t) => {
        const { origin } = await serve(t, options);

        const response = await fetch(`${origin}/diag.html`, { headers });

        assert.equal(response.status, status);
        assert.match(response.headers.get('content-type'), /^text\/html/);
        assert.match(await response.text(), /href="\/"/);
    });
}

test('the terms routes return the terms and the raw terms', async (t) => {
    const { origin } = await serve(t);

    assert.deepEqual(await (await fetch(`${origin}/api/terms`)).json(), TERMS);
    assert.deepEqual(await (await fetch(`${origin}/api/termsRaw`)).json(), RAW_TERMS);
});

test('a known section is returned and an unknown one is not found', async (t) => {
    const { origin } = await serve(t);

    assert.equal((await fetch(`${origin}/api/sections/2`)).status, 200);

    const unknown = await fetch(`${origin}/api/sections/1`);
    assert.equal(unknown.status, 404);
    assert.match(await unknown.text(), /Section 1 not found/);
});

test('evenings is empty when there are no terms', async (t) => {
    const { origin } = await serve(t, { createQueries: () => fakeQueries({ getTerms: async () => [] }) });

    const response = await fetch(`${origin}/api/evenings`);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('osm-data-as-of'), null);
    assert.deepEqual(await response.json(), []);
});

test('evenings says when its data is out of date', async (t) => {
    const staleSince = new Date('2026-12-01T10:00:00Z');
    const { origin } = await serve(t, {
        createQueries: () => fakeQueries({ staleSince, getTerms: async () => [] })
    });

    const response = await fetch(`${origin}/api/evenings`);

    assert.ok(response.headers.get('osm-data-as-of'));
});

test('evenings refuses a date it cannot read', async (t) => {
    const { origin } = await serve(t);

    assert.equal((await fetch(`${origin}/api/evenings?now=rubbish`)).status, 400);
});

test('the session summary needs no login', async (t) => {
    const { origin } = await serve(t, { createQueries: () => fakeQueries({ getTerms: async () => [] }) });

    const response = await fetch(`${origin}/api/session-summary`);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get('osm-data-as-of'), null);
    assert.deepEqual(await response.json(), { term: null, previous: null, next: null, sections: [], weeks: [] });
});

test('the session summary says when its data is out of date', async (t) => {
    const staleSince = new Date('2026-12-01T10:00:00Z');
    const { origin } = await serve(t, {
        createQueries: () => fakeQueries({ staleSince, getTerms: async () => [] })
    });

    const response = await fetch(`${origin}/api/session-summary`);

    assert.equal(response.headers.get('osm-data-as-of'), staleSince.toISOString());
});

test('the session summary refuses a date it cannot read', async (t) => {
    const { origin } = await serve(t);

    assert.equal((await fetch(`${origin}/api/session-summary?now=rubbish`)).status, 400);
});

test('the session summary shows the term asked for', async (t) => {
    const term = (id, startDate, endDate) => ({ id, sectionId: 2, name: `Term ${id}`, startDate, endDate });
    const { origin } = await serve(t, {
        createQueries: () => fakeQueries({
            getTerms: async () => [term(1, '2027-01-04', '2027-02-12'), term(2, '2027-02-22', '2027-03-26')],
            getProgramme: async () => ({ items: [] })
        })
    });
    const summary = async (query) => (await fetch(`${origin}/api/session-summary?now=2027-01-13T12:00:00${query}`)).json();

    assert.equal((await summary('')).term.name, 'Term 1');
    assert.equal((await summary('&term=2027-02-22')).term.name, 'Term 2');
});

test('the session summary page is served', async (t) => {
    const { origin } = await serve(t);

    assert.equal((await fetch(`${origin}/sessions.html`)).status, 200);
});

test('events in the date range are returned and ones before now left out', async (t) => {
    const items = [
        { eventid: '1', name: 'Past', date: '01/10/2026' },
        { eventid: '2', name: 'Coming', date: '12/12/2026' }
    ];
    const { origin } = await serve(t, {
        createQueries: () => fakeQueries({ getEvents: async () => ({ items }) })
    });

    const response = await fetch(`${origin}/api/sections/2/terms/7/events?now=2026-12-10T19:00:00`);
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.match(body, /Coming/);
    assert.doesNotMatch(body, /Past/);
});

test('a failed query gives an internal server error', async (t) => {
    const getTerms = async () => { throw new Error('boom'); };
    const { origin } = await serve(t, { createQueries: () => fakeQueries({ getTerms }) });

    const response = await fetch(`${origin}/api/terms`);

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'Internal Server Error' });
});

test('each request gets its own queries', async (t) => {
    const { origin, createQueries } = await serve(t);

    await fetch(`${origin}/api/terms`);
    await fetch(`${origin}/api/terms`);

    assert.equal(createQueries.mock.callCount(), 2);
});

test('an external background is listed and served', async (t) => {
    const backgroundImagesDir = folder(t);
    fs.writeFileSync(path.join(backgroundImagesDir, 'camp.jpg'), 'image');
    const { origin } = await serve(t, { backgroundImagesDir });

    const { url } = await (await fetch(`${origin}/api/background`)).json();

    assert.equal(url, '/images/backgrounds/external/camp.jpg');
    assert.equal((await fetch(origin + url)).status, 200);
});
