import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { ok, reply, setup } from './support/osmFakes.js';

const RESOURCE = {
    status: true,
    error: null,
    data: {
        full_name: 'Alex Example',
        email: 'alex@example.invalid',
        sections: [{ section_id: 7, group_name: '1st Testville', section_name: 'Otter Pack', section_type: 'cubs' }]
    }
};

const NAMES = [{ id: 7, groupName: '1st Testville', sectionName: 'Otter Pack' }];

function setupNames(t, options) {
    const context = setup(t, options);
    const namesFile = path.join(context.cacheDir, 'oauth_resource.json');

    const writeNames = () => {
        fs.writeFileSync(namesFile, JSON.stringify(NAMES), 'utf-8');
        const modified = new Date(Date.now() - 60 * 60 * 1000);
        fs.utimesSync(namesFile, modified, modified);
    };

    return { ...context, namesFile, writeNames };
}

test('the names are requested from the resource address', async (t) => {
    const { client, fetch } = setupNames(t, { replies: [ok(RESOURCE)] });

    assert.deepEqual(await client.getSectionNames(), NAMES);
    assert.equal(fetch.calls[0].url, 'https://www.onlinescoutmanager.co.uk/oauth/resource');
    assert.equal(fetch.calls[0].options.method, 'GET');
});

test('only the names are saved, not the account holder\'s details', async (t) => {
    const { client, namesFile } = setupNames(t, { replies: [ok(RESOURCE)] });

    await client.getSectionNames();

    assert.deepEqual(JSON.parse(fs.readFileSync(namesFile, 'utf-8')), NAMES);
});

test('old names are used without counting as stale data', async (t) => {
    const { client, writeNames } = setupNames(t, { replies: [reply(404)] });
    writeNames();

    assert.deepEqual(await client.getSectionNames(), NAMES);
    assert.equal(client.staleSince, null);
});

test('a reply without sections keeps the saved names', async (t) => {
    const { client, fetch, namesFile, writeNames } = setupNames(t, { replies: [ok({ status: true, data: {} })] });
    writeNames();

    assert.deepEqual(await client.getSectionNames(), NAMES);
    assert.equal(fetch.calls.length, 1);
    assert.equal(fs.readFileSync(namesFile, 'utf-8'), JSON.stringify(NAMES));
});
