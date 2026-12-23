import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearCacheFiles } from '../cacheFiles.js';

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
