import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeState, ok, reply, setup } from './support/osmFakes.js';

const secondsFromNow = (seconds) => new Date(Date.now() + seconds * 1000);

// The state left by a call that found the allowance nearly used up
const runningLow = ({ secondsAgo, reset }) => fakeState({
    apiState: {
        LastCallTime: secondsFromNow(-secondsAgo),
        TooManyRequests: false,
        RateLimitRemaining: 4,
        RateLimitReset: reset,
        Blocked: false
    }
});

async function callsOsm(t, state) {
    const { client, fetch, writeCache } = setup(t, { state, replies: [ok({ from: 'osm' })] });
    writeCache('{"from":"stale"}', { ageMinutes: 60 });

    const data = await client.getTerms();

    assert.equal(data.from, fetch.calls.length === 1 ? 'osm' : 'stale');
    return fetch.calls.length === 1;
}

test('calls are held back before the rate limit resets', async (t) => {
    assert.equal(await callsOsm(t, runningLow({ secondsAgo: 1790, reset: 1801 })), false);
});

test('calls resume after the rate limit resets', async (t) => {
    assert.equal(await callsOsm(t, runningLow({ secondsAgo: 1810, reset: 1801 })), true);
});

test('a missing reset value holds calls back for an hour', async (t) => {
    // SQLite gives back null when the header was absent
    assert.equal(await callsOsm(t, runningLow({ secondsAgo: 3590, reset: null })), false);
    assert.equal(await callsOsm(t, runningLow({ secondsAgo: 3610, reset: null })), true);
});

test('an oversized reset value is capped at an hour', async (t) => {
    assert.equal(await callsOsm(t, runningLow({ secondsAgo: 3590, reset: 1_900_000_000 })), false);
    assert.equal(await callsOsm(t, runningLow({ secondsAgo: 3610, reset: 1_900_000_000 })), true);
});

test('a last call dated in the future does not hold calls back', async (t) => {
    assert.equal(await callsOsm(t, runningLow({ secondsAgo: -600, reset: 1801 })), true);
});

test('a 429 without Retry-After holds calls back for 60 seconds', async (t) => {
    const { client, fetch, state, writeCache } = setup(t, { replies: [reply(429)] });
    writeCache('{"from":"stale"}', { ageMinutes: 60 });

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(state.apiState.RetryAfterSeconds, 60);
    assert.equal(state.apiState.RetryAfterTime - state.apiState.LastCallTime, 60_000);

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.length, 1);
});

test('stale data is served at once while calls are held back', { timeout: 5000 }, async (t) => {
    const state = runningLow({ secondsAgo: 0, reset: 1801 });
    const { client, fetch, writeCache } = setup(t, { state, retryDelayMs: 60_000 });
    writeCache('{"from":"stale"}', { ageMinutes: 60 });

    assert.deepEqual(await client.getTerms(), { from: 'stale' });
    assert.equal(fetch.calls.length, 0);
});
