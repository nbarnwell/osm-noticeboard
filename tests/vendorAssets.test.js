import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { vendorAssets } from '../vendorAssets.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));

function readPage(name) {
    const html = fs.readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8');
    const addresses = pattern => [...html.matchAll(pattern)].map(match => match[1]);

    return {
        scriptsAndStyles: addresses(/<(?:script\b[^>]*?\ssrc|link\b[^>]*?\shref)="([^"]*)"/g),
        images: addresses(/<img\b[^>]*?\ssrc="([^"]*)"/g)
    };
}

const pages = ['index.html', 'sessions.html'].map(name => ({ name, ...readPage(name) }));
const { scriptsAndStyles } = pages[0];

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

for (const { name, scriptsAndStyles, images } of pages) {
    test(`${name} loads nothing from another host`, () => {
        assert.ok(scriptsAndStyles.length > 0);

        for (const address of [...scriptsAndStyles, ...images]) {
            assert.doesNotMatch(address, /^(https?:|\/\/)/i);
        }
    });

    test(`every script and stylesheet on ${name} is served`, async (t) => {
        const origin = await serve(t);

        for (const address of scriptsAndStyles) {
            const response = await fetch(new URL(address, origin));

            assert.equal(response.status, 200, address);
        }
    });
}

test('the board and the session summary page link to each other', async (t) => {
    const origin = await serve(t);
    const linksOf = async (address) => [...(await (await fetch(new URL(address, origin))).text()).matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)]
        .map(match => new URL(match[1], new URL(address, origin)).href);

    const boardLinks = await linksOf('');
    assert.ok(boardLinks.includes(`${origin}sessions.html`));
    assert.ok(boardLinks.includes(`${origin}diag.html`));
    assert.ok((await linksOf('sessions.html')).includes(origin));
    assert.equal((await fetch(origin)).status, 200);
    assert.equal((await fetch(`${origin}sessions.html`)).status, 200);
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
