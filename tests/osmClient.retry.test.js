import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { OsmRequestError } from '../OsmClient.js';
import { fakeState, ok, reply, setup } from './support/osmFakes.js';

const STALE = { ageMinutes: 60 };

test('fresh cache is returned without calling OSM', async (t) => {
    const { client, fetch, writeCache } = setup(t);
    writeCache('{"from":"cache"}');

    assert.deepEqual(await client.getTerms(), { from: 'cache' });
    assert.equal(fetch.calls.length, 0);
});

test('a network error is retried once', async (t) => {
    const { client, fetch, cacheFile } = setup(t, { replies: [new Error('ECONNRESET'), ok({ a: 1 })] });

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(fetch.calls.length, 2);
    assert.equal(fs.readFileSync(cacheFile, 'utf-8'), '{"a":1}');
});

test('every request has a timeout signal', async (t) => {
    const { client, fetch } = setup(t, {
        state: fakeState({ token: null }),
        replies: [ok({ access_token: 'new' }), ok({ a: 1 })]
    });

    await client.getTerms();

    assert.equal(fetch.calls.length, 2);
    for (const call of fetch.calls) {
        assert.ok(call.options.signal instanceof AbortSignal);
    }
});

test('a body that fails to download is retried', async (t) => {
    const broken = { ok: true, status: 200, headers: new Headers(), text: async () => { throw new Error('aborted'); } };
    const { client, fetch } = setup(t, { replies: [broken, ok({ a: 1 })] });

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(fetch.calls.length, 2);
});

test('two 5xx responses give the stale data', async (t) => {
    const { client, fetch, writeCache } = setup(t, { replies: [reply(500), reply(503)] });
    writeCache('{"from":"stale"}', STALE);

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.length, 2);
    assert.match(console.warn.mock.calls[0].arguments[0], /stale.*60 minutes old/);
});

test('a 4xx response is not retried', async (t) => {
    const { client, fetch, writeCache } = setup(t, { replies: [reply(404, 'nope')] });
    writeCache('{"from":"stale"}', STALE);

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.length, 1);
});

test('the body of an error response is saved with the API state', async (t) => {
    const { client, state } = setup(t, { replies: [reply(404, 'x'.repeat(100_000))] });

    await assert.rejects(client.getTerms(), OsmRequestError);
    assert.equal(state.apiState.LastResponseBody, 'x'.repeat(5000) + '... (truncated)');
});

test('with no cache, the last error is thrown', async (t) => {
    const { client, fetch } = setup(t, { replies: [reply(500), reply(502)] });

    await assert.rejects(client.getTerms(), (error) =>
        error instanceof OsmRequestError && error.retryable && error.message.includes('502'));
    assert.equal(fetch.calls.length, 2);
});

test('an unparsable body is retried and keeps the old file', async (t) => {
    const { client, fetch, cacheFile, writeCache } = setup(t, {
        replies: [reply(200, '<html>'), reply(200, '<html>')]
    });
    writeCache('{"from":"stale"}', STALE);

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.length, 2);
    assert.equal(fs.readFileSync(cacheFile, 'utf-8'), '{"from":"stale"}');
});

const REFUSAL = { status: false, error: { code: 'access-error-3', message: 'No access' }, data: [] };

test('a refusal sent as a 200 is not retried and keeps the old file', async (t) => {
    const { client, fetch, cacheFile, writeCache } = setup(t, { replies: [ok(REFUSAL)] });
    writeCache('{"from":"stale"}', STALE);

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.length, 1);
    assert.equal(fs.readFileSync(cacheFile, 'utf-8'), '{"from":"stale"}');
});

test('a refusal sent as a 200 is thrown when there is no cache', async (t) => {
    const { client, fetch } = setup(t, { replies: [ok(REFUSAL)] });

    await assert.rejects(client.getTerms(), (error) =>
        error instanceof OsmRequestError && error.message.includes('access-error-3'));
    assert.equal(fetch.calls.length, 1);
});

test('valid JSON null is a success', async (t) => {
    const { client, fetch } = setup(t, { replies: [reply(200, 'null')] });

    assert.equal(await client.getTerms(), null);
    assert.equal(fetch.calls.length, 1);
});

test('a successful response replaces the old file', async (t) => {
    const { client, cacheDir, cacheFile, writeCache } = setup(t, {
        replies: [reply(200, 'var data_holder = {"from":"osm"}')]
    });
    writeCache('{"from":"stale"}', STALE);

    assert.deepEqual(await client.getTerms(), { from: 'osm' });
    assert.equal(fs.readFileSync(cacheFile, 'utf-8'), '{"from":"osm"}');
    assert.equal(fs.readdirSync(cacheDir).length, 1);
});

test('data is still returned when it cannot be saved', async (t) => {
    const { client, fetch, cacheDir, cacheFile } = setup(t, { replies: [ok({ a: 1 })] });
    // A directory where the cache file belongs makes the rename fail
    fs.mkdirSync(cacheFile);
    fs.utimesSync(cacheFile, new Date(0), new Date(0));

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(fetch.calls.length, 1);
    assert.equal(fs.readdirSync(cacheDir).length, 1, 'the temporary file is removed');
});

test('calls held back by the API state are not retried', async (t) => {
    const { client, fetch, writeCache } = setup(t, { state: fakeState({ apiState: { Blocked: true } }) });
    writeCache('{"from":"stale"}', STALE);

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.length, 0);
});

test('a 5xx from the token endpoint is retried', async (t) => {
    const { client, fetch } = setup(t, {
        state: fakeState({ token: null }),
        replies: [reply(503), ok({ access_token: 'new' }), ok({ a: 1 })]
    });

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(fetch.calls.length, 3);
});

test('a refused token request is not retried', async (t) => {
    const { client, fetch, writeCache } = setup(t, {
        state: fakeState({ token: null }),
        replies: [reply(401)]
    });
    writeCache('{"from":"stale"}', STALE);

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.length, 1);
});

test('staleSince is null after fresh data', async (t) => {
    const { client } = setup(t, { replies: [ok({ a: 1 })] });

    await client.getTerms();

    assert.equal(client.staleSince, null);
});

test('staleSince is null after a cache file that has not expired', async (t) => {
    const { client, writeCache } = setup(t);
    writeCache('{"from":"cache"}');

    await client.getTerms();

    assert.equal(client.staleSince, null);
});

test('staleSince is when the stale data was saved', async (t) => {
    const { client, cacheFile, writeCache } = setup(t, { state: fakeState({ apiState: { Blocked: true } }) });
    writeCache('{"from":"stale"}', STALE);

    await client.getTerms();

    assert.deepEqual(client.staleSince, fs.statSync(cacheFile).mtime);
});

for (const olderFirst of [true, false]) {
    test(`staleSince is the older time when the older file is read ${olderFirst ? 'first' : 'second'}`, async (t) => {
        const { client, cacheDir, cacheFile, writeCache } = setup(t, { state: fakeState({ apiState: { Blocked: true } }) });
        writeCache('{"from":"terms"}', STALE);
        const configFile = path.join(cacheDir, 'api.php_action=getSectionConfig.json');
        fs.writeFileSync(configFile, '{"from":"config"}');
        const older = new Date(Date.now() - 3 * 60 * 60 * 1000);
        fs.utimesSync(configFile, older, older);

        const reads = [() => client.getSectionConfig(), () => client.getTerms()];
        for (const read of olderFirst ? reads : reads.reverse()) {
            await read();
        }

        assert.deepEqual(client.staleSince, fs.statSync(configFile).mtime);
        assert.notDeepEqual(client.staleSince, fs.statSync(cacheFile).mtime);
    });
}
