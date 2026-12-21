import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

test('clearTokenIfMatches only deletes the token it is given', async (t) => {
    // appState opens cache/token.db under the current directory, so move before importing it
    const originalDir = process.cwd();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osm-state-test-'));
    process.chdir(tempDir);
    const { getDb, saveToken, getToken, clearTokenIfMatches } = await import('../appState.js');
    t.after(async () => {
        await (await getDb()).close();
        process.chdir(originalDir);
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    await saveToken('new-token');

    await clearTokenIfMatches('old-token');
    assert.deepEqual(await getToken(), { token: 'new-token' });

    await clearTokenIfMatches('new-token');
    assert.equal(await getToken(), null);
});
