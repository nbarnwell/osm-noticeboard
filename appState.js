// Simple atomic token and API state storage using node:sqlite
// Used by OsmClient.js for token and API state storage

import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';

const DB_FILE = path.join(process.cwd(), 'cache', 'token.db');

// Ensure parent directory exists to avoid SQLITE_CANTOPEN
try {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
} catch (e) {
    console.error('Failed to create cache directory for DB file:', e);
    throw e;
}

let db;

function setUpSchema(database) {
    database.exec('PRAGMA journal_mode = WAL');
    database.exec('PRAGMA busy_timeout = 5000');

    database.exec(`CREATE TABLE IF NOT EXISTS token (
        id INTEGER PRIMARY KEY CHECK (id = 0),
        token TEXT NOT NULL
    )`);

    database.exec(`CREATE TABLE IF NOT EXISTS api_state (
        id INTEGER PRIMARY KEY CHECK (id = 0),
        LastCallTime TEXT NOT NULL,
        TooManyRequests INTEGER NOT NULL,
        RetryAfterSeconds INTEGER NOT NULL,
        RetryAfterTime TEXT NOT NULL,
        RateLimitLimit INTEGER,
        RateLimitRemaining INTEGER,
        RateLimitReset INTEGER,
        Blocked INTEGER NOT NULL,
        LastResponseBody TEXT
    )`);

    try {
        database.exec('ALTER TABLE api_state ADD COLUMN LastResponseBody TEXT');
        console.log('Migration: Added LastResponseBody column to api_state table');
    } catch (e) {
        if (!e.message.includes('duplicate column name')) {
            console.error('Migration error:', e.message);
        }
    }
}

export function getDb() {
    if (db) return db;

    const database = new DatabaseSync(DB_FILE);
    try {
        setUpSchema(database);
    } catch (e) {
        database.close();
        throw e;
    }

    // Shared only once set up, so a failed setup is tried again on the next call
    db = database;
    return db;
}

export async function initTokenDb() {
    return getDb();
}

export async function saveToken(token) {
    getDb().prepare('INSERT OR REPLACE INTO token (id, token) VALUES (0, ?)').run(token);
}

export async function getToken() {
    const row = getDb().prepare('SELECT token FROM token WHERE id = 0').get();
    return row ? { token: row.token } : null;
}

export async function clearToken() {
    getDb().prepare('DELETE FROM token WHERE id = 0').run();
}

export async function clearTokenIfMatches(token) {
    getDb().prepare('DELETE FROM token WHERE id = 0 AND token = ?').run(token);
}

export async function saveApiState(apiState) {
    getDb().prepare(
        `INSERT OR REPLACE INTO api_state
            (id, LastCallTime, TooManyRequests, RetryAfterSeconds, RetryAfterTime,
             RateLimitLimit, RateLimitRemaining, RateLimitReset, Blocked, LastResponseBody)
            VALUES (0, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
        apiState.LastCallTime.toISOString(),
        apiState.TooManyRequests ? 1 : 0,
        apiState.RetryAfterSeconds,
        apiState.RetryAfterTime.toISOString(),
        apiState.RateLimitLimit,
        apiState.RateLimitRemaining,
        apiState.RateLimitReset,
        apiState.Blocked ? 1 : 0,
        apiState.LastResponseBody
    );
}

export async function getApiState() {
    const row = getDb().prepare('SELECT * FROM api_state WHERE id = 0').get();
    if (!row) {
        return null;
    }
    return {
        LastCallTime: new Date(row.LastCallTime),
        TooManyRequests: row.TooManyRequests === 1,
        RetryAfterSeconds: row.RetryAfterSeconds,
        RetryAfterTime: new Date(row.RetryAfterTime),
        RateLimitLimit: row.RateLimitLimit,
        RateLimitRemaining: row.RateLimitRemaining,
        RateLimitReset: row.RateLimitReset,
        Blocked: row.Blocked === 1,
        LastResponseBody: row.LastResponseBody
    };
}

export async function clearApiState() {
    getDb().prepare('DELETE FROM api_state WHERE id = 0').run();
}

export async function clearAllState() {
    getDb().prepare('DELETE FROM token WHERE id = 0').run();
    getDb().prepare('DELETE FROM api_state WHERE id = 0').run();
}
