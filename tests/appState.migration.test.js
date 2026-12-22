import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';

// Creates a database as it was before api_state had a LastResponseBody column
function createOldDatabase(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    db.exec(`
        CREATE TABLE token (
            id INTEGER PRIMARY KEY CHECK (id = 0),
            token TEXT NOT NULL
        );
        CREATE TABLE api_state (
            id INTEGER PRIMARY KEY CHECK (id = 0),
            LastCallTime TEXT NOT NULL,
            TooManyRequests INTEGER NOT NULL,
            RetryAfterSeconds INTEGER NOT NULL,
            RetryAfterTime TEXT NOT NULL,
            RateLimitLimit INTEGER,
            RateLimitRemaining INTEGER,
            RateLimitReset INTEGER,
            Blocked INTEGER NOT NULL
        );
        INSERT INTO token (id, token) VALUES (0, 'old-token');
        INSERT INTO api_state VALUES
            (0, '2026-01-02T03:04:05.678Z', 0, 0, '2026-01-02T03:04:05.678Z', 1000, 42, 1800, 1);
    `);
    db.close();
}

test('an existing database without LastResponseBody keeps working', async (t) => {
    const originalDir = process.cwd();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osm-migration-test-'));
    createOldDatabase(path.join(tempDir, 'cache', 'token.db'));

    // appState opens cache/token.db under the current directory, so move before importing it
    process.chdir(tempDir);
    const { getDb, getToken, getApiState, saveApiState } = await import('../appState.js');
    t.after(async () => {
        await (await getDb()).close();
        process.chdir(originalDir);
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    const oldState = {
        LastCallTime: new Date('2026-01-02T03:04:05.678Z'),
        TooManyRequests: false,
        RetryAfterSeconds: 0,
        RetryAfterTime: new Date('2026-01-02T03:04:05.678Z'),
        RateLimitLimit: 1000,
        RateLimitRemaining: 42,
        RateLimitReset: 1800,
        Blocked: true,
        LastResponseBody: null
    };
    assert.deepStrictEqual(await getToken(), { token: 'old-token' });
    assert.deepStrictEqual(await getApiState(), oldState);

    const newState = { ...oldState, LastResponseBody: 'response' };
    await saveApiState(newState);
    assert.deepStrictEqual(await getApiState(), newState);
});
