import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { OsmRequestError } from '../OsmClient.js';
import { hang, ok, reply, setup } from './support/osmFakes.js';

const STALE = { ageMinutes: 60 };
const quarterHourMs = 15 * 60 * 1000;
const networkError = () => new Error('ECONNRESET');
const REFUSAL = { status: false, error: { code: 'access-error-3', message: 'No access' }, data: [] };

// The clock starts a minute into a quarter hour, and near the real time as cache files are dated from that
function setupWithClock(t, options) {
    const clock = { time: Math.floor(Date.now() / quarterHourMs) * quarterHourMs + 60_000 };
    const context = setup(t, { now: () => new Date(clock.time), ...options });

    const writeConfigCache = (text) => {
        const file = path.join(context.cacheDir, 'api.php_action=getSectionConfig.json');
        fs.writeFileSync(file, text, 'utf-8');
        const modified = new Date(Date.now() - STALE.ageMinutes * 60 * 1000);
        fs.utimesSync(file, modified, modified);
    };

    return { ...context, clock, writeConfigCache };
}

const failures = [
    ['network errors', () => [networkError(), networkError()]],
    ['server errors', () => [reply(503), reply(503)]],
    ['hangs', () => [hang, hang]]
];

for (const [name, replies] of failures) {
    test(`after two ${name}, another client uses saved data without calling OSM`, async (t) => {
        const { client, newClient, fetch, writeCache, writeConfigCache } = setupWithClock(t, {
            replies: replies(),
            quickRequestTimeoutMs: 20
        });
        writeCache('{"from":"terms"}', STALE);
        writeConfigCache('{"from":"config"}');

        await client.getTerms();
        const second = newClient();

        assert.deepEqual(await second.getSectionConfig(), { from: 'config' });
        assert.equal(fetch.calls.length, 2);
        assert.notEqual(second.staleSince, null);
    });
}

for (const [name, refusal] of [['a 404', () => reply(404)], ['a refusal sent as a 200', () => ok(REFUSAL)]]) {
    test(`${name} does not start an outage`, async (t) => {
        const { client, fetch, writeCache, writeConfigCache } = setupWithClock(t, {
            replies: [refusal(), ok({ a: 1 })]
        });
        writeCache('{"from":"terms"}', STALE);
        writeConfigCache('{"from":"config"}');

        await client.getTerms();

        assert.deepEqual(await client.getSectionConfig(), { a: 1 });
        assert.equal(fetch.calls.length, 2);
    });
}

test('a failure followed by a successful retry does not start an outage', async (t) => {
    const { client, fetch, writeCache, writeConfigCache } = setupWithClock(t, {
        replies: [networkError(), ok({ a: 1 }), ok({ b: 2 })]
    });
    writeCache('{"from":"terms"}', STALE);
    writeConfigCache('{"from":"config"}');

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(client.staleSince, null);
    assert.deepEqual(await client.getSectionConfig(), { b: 2 });
    assert.equal(fetch.calls.length, 3);
});

test('during an outage, a successful request with no saved data ends it', async (t) => {
    const { client, fetch, writeCache } = setupWithClock(t, {
        replies: [networkError(), networkError(), ok({ a: 1 }), ok({ b: 2 })]
    });
    writeCache('{"from":"terms"}', STALE);
    await client.getTerms();

    assert.deepEqual(await client.getSectionConfig(), { a: 1 });
    assert.equal(fetch.calls.length, 3);
    assert.deepEqual(await client.getTerms(), { b: 2 });
    assert.equal(fetch.calls.length, 4);
});

test('during an outage, a request with no saved data is tried only once', async (t) => {
    const { client, fetch, writeCache } = setupWithClock(t, {
        replies: [networkError(), networkError(), networkError()]
    });
    writeCache('{"from":"terms"}', STALE);
    await client.getTerms();

    await assert.rejects(client.getSectionConfig(), OsmRequestError);
    assert.equal(fetch.calls.length, 3);
});

test('OSM is tried again after 31 seconds', async (t) => {
    const { client, fetch, clock, writeCache } = setupWithClock(t, {
        replies: [networkError(), networkError(), ok({ a: 1 })]
    });
    writeCache('{"from":"terms"}', STALE);
    await client.getTerms();

    clock.time += 31_000;

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(fetch.calls.length, 3);
});

test('OSM is tried again at the next quarter hour', async (t) => {
    const { client, fetch, clock, writeCache } = setupWithClock(t, {
        replies: [networkError(), networkError(), ok({ a: 1 })]
    });
    writeCache('{"from":"terms"}', STALE);
    const nextQuarterHour = clock.time - 60_000 + quarterHourMs;
    clock.time = nextQuarterHour - 5_000;
    await client.getTerms();

    clock.time = nextQuarterHour;

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(fetch.calls.length, 3);
});

test('one item failing while another succeeds does not start an outage', async (t) => {
    const retryStarted = Promise.withResolvers();
    const retryReply = Promise.withResolvers();
    const { client, newClient, fetch, writeCache, writeConfigCache } = setupWithClock(t, {
        replies: [
            networkError(),
            () => {
                retryStarted.resolve();
                return retryReply.promise;
            },
            ok({ a: 1 }),
            ok({ b: 2 })
        ]
    });
    writeCache('{"from":"terms"}', STALE);
    writeConfigCache('{"from":"config"}');

    const terms = client.getTerms();
    await retryStarted.promise;
    assert.deepEqual(await newClient().getSectionConfig(), { a: 1 });
    retryReply.reject(networkError());
    assert.deepEqual(await terms, { from: 'terms' });

    assert.deepEqual(await newClient().getTerms(), { b: 2 });
    assert.equal(fetch.calls.length, 4);
});

test('with saved data, each try has the shorter time limit', { timeout: 5000 }, async (t) => {
    const { client, fetch, writeCache } = setupWithClock(t, {
        replies: [hang, hang],
        requestTimeoutMs: 60_000,
        quickRequestTimeoutMs: 20
    });
    writeCache('{"from":"terms"}', STALE);

    assert.deepEqual(await client.getTerms(), { from: 'terms' });
    assert.equal(fetch.calls.length, 2);
});

test('with no saved data, each try has the longer time limit', { timeout: 5000 }, async (t) => {
    const { client, fetch } = setupWithClock(t, {
        replies: [hang, hang],
        requestTimeoutMs: 20,
        quickRequestTimeoutMs: 60_000
    });

    await assert.rejects(client.getTerms(), OsmRequestError);
    assert.equal(fetch.calls.length, 2);
});
