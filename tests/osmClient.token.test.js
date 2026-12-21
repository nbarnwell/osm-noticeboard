import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeState, ok, reply, setup } from './support/osmFakes.js';

const tokenReply = () => ok({ access_token: 'token-2' });
const isTokenCall = (call) => call.url.endsWith('/oauth/token');
const bearer = (call) => call.options.headers.Authorization;

test('a 403 is retried once with a new token', async (t) => {
    const { client, fetch, state } = setup(t, { replies: [reply(403), tokenReply(), ok({ a: 1 })] });

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(state.token, 'token-2');
    assert.deepEqual(fetch.calls.filter(c => !isTokenCall(c)).map(bearer), ['Bearer token-1', 'Bearer token-2']);
});

test('a second 403 gives up and serves the stale data', async (t) => {
    const { client, fetch, state, writeCache } = setup(t, { replies: [reply(403), tokenReply(), reply(403)] });
    writeCache('{"from":"stale"}', { ageMinutes: 60 });

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.filter(isTokenCall).length, 1);
    assert.equal(fetch.calls.filter(c => !isTokenCall(c)).length, 2);
    assert.equal(state.token, 'token-2', 'the new token is kept');
});

test('a second 403 with no cache throws a non-retryable error', async (t) => {
    const { client } = setup(t, { replies: [reply(403), tokenReply(), reply(403)] });

    await assert.rejects(client.getTerms(), { name: 'OsmRequestError', retryable: false });
});

test('the API state of a 403 is recorded and a block stops further calls', async (t) => {
    const { client, fetch, state, writeCache } = setup(t, {
        replies: [reply(403, 'blocked', { 'X-Blocked': 'true', 'X-RateLimit-Remaining': '42' })]
    });
    writeCache('{"from":"stale"}', { ageMinutes: 60 });

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.length, 1);
    assert.equal(state.apiState.Blocked, true);
    assert.equal(state.apiState.RateLimitRemaining, 42);
    assert.equal(state.apiState.LastResponseBody, 'blocked');
});

test('a late 403 for an old token keeps the new one', async (t) => {
    const state = fakeState();
    // Another request replaces the token while this one is in flight
    const lateRejection = () => {
        state.token = 'token-2';
        return reply(403);
    };
    const { client, fetch } = setup(t, { state, replies: [lateRejection, ok({ a: 1 })] });

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(fetch.calls.filter(isTokenCall).length, 0);
    assert.equal(bearer(fetch.calls[1]), 'Bearer token-2');
});
