import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getBackgroundCandidates, getUploadProblem, saveBackground } from '../backgrounds.js';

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

const JPEG = Buffer.from('\xff\xd8\xff\xe0photo', 'latin1');

const IMAGES = [
    ['JPEG', '.jpg', JPEG],
    ['PNG', '.png', Buffer.from('\x89PNG\r\n\x1a\nphoto', 'latin1')],
    ['GIF87a', '.gif', Buffer.from('GIF87aphoto')],
    ['GIF89a', '.gif', Buffer.from('GIF89aphoto')],
    ['WebP', '.webp', Buffer.from('RIFF\0\0\0\0WEBPphoto')]
];

for (const [type, extension, bytes] of IMAGES) {
    test(`a ${type} image is saved and becomes a background`, async (t) => {
        const dir = folder(t);

        await saveBackground(dir, bytes);

        const [name, ...others] = fs.readdirSync(dir);
        assert.deepEqual(others, []);
        assert.match(name, new RegExp(`^upload-[0-9a-f]{16}\\${extension}$`));
        assert.deepEqual(fs.readFileSync(path.join(dir, name)), bytes);
        assert.deepEqual(getBackgroundCandidates(dir), [external(name)]);
    });
}

const NOT_IMAGES = [
    ['text', Buffer.from('hello')],
    ['nothing', Buffer.alloc(0)],
    ['a RIFF file that is not WebP', Buffer.from('RIFF\0\0\0\0WAVEsound')],
    ['a HEIC image', Buffer.from('\0\0\0\x18ftypheic', 'latin1')]
];

for (const [what, bytes] of NOT_IMAGES) {
    test(`${what} is refused and not saved`, async (t) => {
        const dir = folder(t);

        await assert.rejects(saveBackground(dir, bytes), { status: 415 });
        assert.deepEqual(fs.readdirSync(dir), []);
    });
}

test('the same photo is only saved once', async (t) => {
    const dir = folder(t);

    await saveBackground(dir, JPEG);
    await saveBackground(dir, JPEG);

    assert.equal(fs.readdirSync(dir).length, 1);
});

test('different photos are saved separately', async (t) => {
    const dir = folder(t);

    await saveBackground(dir, JPEG);
    await saveBackground(dir, Buffer.concat([JPEG, Buffer.from('2')]));

    assert.equal(fs.readdirSync(dir).length, 2);
});

test('a photo that cannot be saved leaves no temporary file behind', async (t) => {
    const dir = folder(t);
    const failure = new Error('disk full');
    t.mock.method(fs.promises, 'rename', async () => { throw failure; });

    await assert.rejects(saveBackground(dir, JPEG), failure);
    assert.deepEqual(fs.readdirSync(dir), []);
});

test('photos cannot be added until a folder is set', () => {
    assert.match(getUploadProblem(undefined), /BACKGROUND_IMAGES_DIR/);
});

test('photos cannot be added to a missing folder or a file', (t) => {
    const dir = folder(t, 'file.jpg');

    for (const notAFolder of [path.join(dir, 'missing'), path.join(dir, 'file.jpg')]) {
        assert.ok(getUploadProblem(notAFolder).includes(notAFolder));
    }
});

test('photos can be added to a folder', (t) => {
    assert.equal(getUploadProblem(folder(t)), null);
});

test('a temporary file that disappears while the folder is read does not hide the photos', (t) => {
    const dir = folder(t, 'camp.jpg', 'uploading.tmp');
    const statSync = fs.statSync;
    t.mock.method(fs, 'statSync', (file, ...options) => {
        if (file.endsWith('.tmp')) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
        return statSync(file, ...options);
    });

    assert.deepEqual(getBackgroundCandidates(dir), [external('camp.jpg')]);
});
