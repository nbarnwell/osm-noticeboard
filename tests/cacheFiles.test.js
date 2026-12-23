import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearCacheFiles, deleteOldCacheFiles } from '../cacheFiles.js';

function folder(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}

test('only the .json files directly inside the folder are deleted and counted', (t) => {
    const dir = folder(t);
    fs.mkdirSync(path.join(dir, 'sub.json'));
    for (const name of ['one.json', 'two.json', 'token.db', path.join('sub.json', 'kept.json')]) {
        fs.writeFileSync(path.join(dir, name), '{}');
    }

    assert.equal(clearCacheFiles(dir), 2);

    assert.deepEqual(fs.readdirSync(dir).sort(), ['sub.json', 'token.db']);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'sub.json')), ['kept.json']);
});

test('a missing folder has nothing to delete', (t) => {
    assert.equal(clearCacheFiles(path.join(folder(t), 'missing')), 0);
});

const dayMs = 24 * 60 * 60 * 1000;
const maxAgeMs = 30 * dayMs;
const now = Date.parse('2026-06-15T12:00:00Z');

function saved(dir, name, daysAgo) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, '{}');
    const date = new Date(now - daysAgo * dayMs);
    fs.utimesSync(file, date, date);
}

test('saved responses more than 30 days older than the newest are deleted and counted', (t) => {
    const dir = folder(t);
    saved(dir, 'newest.json', 0);
    saved(dir, 'older.json', 29);
    saved(dir, 'old.json', 31);

    assert.equal(deleteOldCacheFiles(dir, maxAgeMs, now), 1);

    assert.deepEqual(fs.readdirSync(dir).sort(), ['newest.json', 'older.json']);
});

test('nothing is deleted after a long time without reaching OSM', (t) => {
    const dir = folder(t);
    saved(dir, 'newest.json', 60);
    saved(dir, 'older.json', 89);

    assert.equal(deleteOldCacheFiles(dir, maxAgeMs, now), 0);

    assert.deepEqual(fs.readdirSync(dir).sort(), ['newest.json', 'older.json']);
});

test('old temporary files are deleted and new ones kept', (t) => {
    const dir = folder(t);
    saved(dir, 'x.json', 0);
    saved(dir, 'x.json.0b7e4c1a-old.tmp', 31);
    saved(dir, 'x.json.9f2d8a3c-new.tmp', 1);

    assert.equal(deleteOldCacheFiles(dir, maxAgeMs, now), 1);

    assert.deepEqual(fs.readdirSync(dir).sort(), ['x.json', 'x.json.9f2d8a3c-new.tmp']);
});

test('the database files and folders are kept however old they are', (t) => {
    const dir = folder(t);
    saved(dir, 'newest.json', 0);
    for (const name of ['token.db', 'token.db-wal', 'token.db-shm']) saved(dir, name, 90);
    fs.mkdirSync(path.join(dir, 'sub.json'));
    const old = new Date(now - 90 * dayMs);
    fs.utimesSync(path.join(dir, 'sub.json'), old, old);

    assert.equal(deleteOldCacheFiles(dir, maxAgeMs, now), 0);

    assert.deepEqual(fs.readdirSync(dir).sort(),
        ['newest.json', 'sub.json', 'token.db', 'token.db-shm', 'token.db-wal']);
});

test('a file dated in the future does not make recent files look old', (t) => {
    const dir = folder(t);
    saved(dir, 'future.json', -365);
    saved(dir, 'recent.json', 29);

    assert.equal(deleteOldCacheFiles(dir, maxAgeMs, now), 0);

    assert.deepEqual(fs.readdirSync(dir).sort(), ['future.json', 'recent.json']);
});

test('an empty or missing folder has no old files to delete', (t) => {
    const dir = folder(t);

    assert.equal(deleteOldCacheFiles(dir, maxAgeMs, now), 0);
    assert.equal(deleteOldCacheFiles(path.join(dir, 'missing'), maxAgeMs, now), 0);
});
