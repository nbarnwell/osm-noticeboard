import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAlpha } from './support/pngAlpha.js';

// The page sets the space around the logos, so the files mustn't add any of their own
const imagesDir = fileURLToPath(new URL('../public/images', import.meta.url));
const sectionsDir = path.join(imagesDir, 'sections');
const logos = [
    ...fs.readdirSync(sectionsDir).filter(name => name.endsWith('.png')).map(name => path.join(sectionsDir, name)),
    path.join(imagesDir, 'scouts-logo.png'),
];

for (const logo of logos) {
    test(`${path.basename(logo)} has no empty space around the logo`, () => {
        const { width, height, alphaAt } = readAlpha(logo);
        const visibleInRow = y => Array.from({ length: width }, (_, x) => x).some(x => alphaAt(x, y) > 0);
        const visibleInColumn = x => Array.from({ length: height }, (_, y) => y).some(y => alphaAt(x, y) > 0);

        assert.ok(visibleInRow(0), 'the top row is empty');
        assert.ok(visibleInRow(height - 1), 'the bottom row is empty');
        assert.ok(visibleInColumn(0), 'the left column is empty');
        assert.ok(visibleInColumn(width - 1), 'the right column is empty');
    });
}
