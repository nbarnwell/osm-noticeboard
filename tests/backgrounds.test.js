import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getBackgroundCandidates } from '../backgrounds.js';

const DEFAULTS = [{ url: '/images/backgrounds/background.jpg' }];

function folder(t, ...names) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backgrounds-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const name of names) fs.writeFileSync(path.join(dir, name), 'image');
    return dir;
}

const external = name => ({ url: `/images/backgrounds/external/${name}` });

test('external images are used instead of the default ones, in name order', (t) => {
    const dir = folder(t, 'b.PNG', 'a.jpg');

    assert.deepEqual(getBackgroundCandidates(dir), [external('a.jpg'), external('b.PNG')]);
});

test('an empty folder falls back to the default images', (t) => {
    assert.deepEqual(getBackgroundCandidates(folder(t)), DEFAULTS);
});

test('a missing folder falls back to the default images', (t) => {
    assert.deepEqual(getBackgroundCandidates(path.join(folder(t), 'missing')), DEFAULTS);
});

test('no folder falls back to the default images', () => {
    assert.deepEqual(getBackgroundCandidates(undefined), DEFAULTS);
});

test('other file types and subfolders are ignored', (t) => {
    const dir = folder(t, 'notes.txt', 'photo.webp');
    fs.mkdirSync(path.join(dir, 'album.jpg'));

    assert.deepEqual(getBackgroundCandidates(dir), [external('photo.webp')]);
});

test('names with spaces are encoded', (t) => {
    const dir = folder(t, 'summer camp.gif');

    assert.deepEqual(getBackgroundCandidates(dir), [external('summer%20camp.gif')]);
});
