import test from 'node:test';
import assert from 'node:assert/strict';
import { sendOsmData } from '../osmResponse.js';

function fakeRes() {
    const res = {
        headers: {},
        body: undefined,
        set(name, value) { res.headers[name] = value; },
        json(data) { res.body = data; }
    };
    return res;
}

test('fresh data is sent with no time and must not be stored', () => {
    const res = fakeRes();
    const data = [{ id: 1 }];

    sendOsmData(res, { staleSince: null }, data);

    assert.deepEqual(res.headers, { 'Cache-Control': 'no-store' });
    assert.equal(res.body, data);
});

test('stale data is sent with the time it was saved', () => {
    const res = fakeRes();
    const data = [{ id: 1 }];

    sendOsmData(res, { staleSince: new Date('2026-01-13T18:45:00Z') }, data);

    assert.equal(res.headers['OSM-Data-As-Of'], '2026-01-13T18:45:00.000Z');
    assert.equal(res.body, data);
});
