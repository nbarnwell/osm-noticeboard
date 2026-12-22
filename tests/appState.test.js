import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

function apiState(overrides = {}) {
    return {
        LastCallTime: new Date('2026-01-02T03:04:05.678Z'),
        TooManyRequests: true,
        RetryAfterSeconds: 90,
        RetryAfterTime: new Date('2026-01-02T03:05:35.678Z'),
        RateLimitLimit: 1000,
        RateLimitRemaining: 42,
        RateLimitReset: 1800,
        Blocked: false,
        LastResponseBody: '{"error":"slow down"}',
        ...overrides
    };
}

describe('appState', () => {
    let appState;
    let originalDir;
    let tempDir;

    before(async () => {
        // appState opens cache/token.db under the current directory, so move before importing it.
        // It is a singleton, so every test in this file shares that database.
        originalDir = process.cwd();
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osm-state-test-'));
        process.chdir(tempDir);
        appState = await import('../appState.js');
    });

    after(async () => {
        await (await appState.getDb()).close();
        process.chdir(originalDir);
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    beforeEach(async () => {
        await appState.clearAllState();
    });

    it('returns null when nothing is saved', async () => {
        assert.strictEqual(await appState.getToken(), null);
        assert.strictEqual(await appState.getApiState(), null);
    });

    it('round-trips a full API state', async () => {
        for (const state of [
            apiState({ TooManyRequests: true, Blocked: false }),
            apiState({ TooManyRequests: false, Blocked: true })
        ]) {
            await appState.saveApiState(state);
            assert.deepStrictEqual(await appState.getApiState(), state);
        }
    });

    it('stores missing rate limit headers and response body as null', async () => {
        await appState.saveApiState(apiState({
            RateLimitLimit: NaN,
            RateLimitRemaining: NaN,
            RateLimitReset: NaN,
            LastResponseBody: null
        }));

        const saved = await appState.getApiState();
        assert.strictEqual(saved.RateLimitLimit, null);
        assert.strictEqual(saved.RateLimitRemaining, null);
        assert.strictEqual(saved.RateLimitReset, null);
        assert.strictEqual(saved.LastResponseBody, null);
    });

    it('keeps only the latest token and API state', async () => {
        await appState.saveToken('first-token');
        await appState.saveToken('second-token');
        await appState.saveApiState(apiState({ RetryAfterSeconds: 1 }));
        await appState.saveApiState(apiState({ RetryAfterSeconds: 2 }));

        assert.deepStrictEqual(await appState.getToken(), { token: 'second-token' });
        assert.deepStrictEqual(await appState.getApiState(), apiState({ RetryAfterSeconds: 2 }));
    });

    it('clears the token and API state separately or together', async () => {
        const saveBoth = async () => {
            await appState.saveToken('token');
            await appState.saveApiState(apiState());
        };

        await saveBoth();
        await appState.clearToken();
        assert.strictEqual(await appState.getToken(), null);
        assert.deepStrictEqual(await appState.getApiState(), apiState());

        await saveBoth();
        await appState.clearApiState();
        assert.deepStrictEqual(await appState.getToken(), { token: 'token' });
        assert.strictEqual(await appState.getApiState(), null);

        await saveBoth();
        await appState.clearAllState();
        assert.strictEqual(await appState.getToken(), null);
        assert.strictEqual(await appState.getApiState(), null);
    });

    it('clearTokenIfMatches only deletes the token it is given', async () => {
        await appState.saveToken('new-token');

        await appState.clearTokenIfMatches('old-token');
        assert.deepStrictEqual(await appState.getToken(), { token: 'new-token' });

        await appState.clearTokenIfMatches('new-token');
        assert.strictEqual(await appState.getToken(), null);
    });
});
