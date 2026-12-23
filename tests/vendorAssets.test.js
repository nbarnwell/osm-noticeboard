import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { vendorAssets } from '../vendorAssets.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const page = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

const addresses = pattern => [...page.matchAll(pattern)].map(match => match[1]);
const scriptsAndStyles = addresses(/<(?:script\b[^>]*?\ssrc|link\b[^>]*?\shref)="([^"]*)"/g);
const images = addresses(/<img\b[^>]*?\ssrc="([^"]*)"/g);

// Serves public/ and the vendor files as the app does, and returns the URL
async function serve(t) {
    const app = express();
    app.use(express.static(publicDir));
    app.use('/vendor', vendorAssets);

    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });

    return `http://127.0.0.1:${server.address().port}/`;
}

test('the board loads nothing from another host', () => {
    assert.ok(scriptsAndStyles.length > 0);

    for (const address of [...scriptsAndStyles, ...images]) {
        assert.doesNotMatch(address, /^(https?:|\/\/)/i);
    }
});

test('every script and stylesheet on the board is served', async (t) => {
    const origin = await serve(t);

    for (const address of scriptsAndStyles) {
        const response = await fetch(new URL(address, origin));

        assert.equal(response.status, 200, address);
    }
});

test('every font file named by the font stylesheets is served', async (t) => {
    const origin = await serve(t);
    const stylesheets = scriptsAndStyles.filter(address => address.includes('nunito-sans'));
    assert.equal(stylesheets.length, 2);

    for (const stylesheet of stylesheets) {
        const stylesheetUrl = new URL(stylesheet, origin);
        const css = await (await fetch(stylesheetUrl)).text();
        const fonts = [...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map(match => match[1]);
        assert.ok(fonts.length > 0, stylesheet);

        for (const font of fonts) {
            const response = await fetch(new URL(font, stylesheetUrl));

            assert.equal(response.status, 200, font);
        }
    }
});

test('other installed packages are not served', async (t) => {
    const origin = await serve(t);

    const response = await fetch(new URL('vendor/express/package.json', origin));

    assert.equal(response.status, 404);
});
