import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { readNow } from '../nowParameter.js';

function run(query) {
    const res = {
        locals: {},
        statusCode: 200,
        body: undefined,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
    let nextCalls = 0;

    readNow({ query }, res, () => { nextCalls++; });

    return { res, nextCalls };
}

test('a valid now is parsed and the request carries on', () => {
    const { res, nextCalls } = run({ now: '2026-01-14T18:45:00' });

    assert.equal(res.locals.now.toMillis(), DateTime.fromISO('2026-01-14T18:45:00').toMillis());
    assert.equal(nextCalls, 1);
});

test('without now, the current time is used', (t) => {
    const current = new Date(2026, 0, 14, 19, 10);
    t.mock.timers.enable({ apis: ['Date'], now: current });

    const { res, nextCalls } = run({});

    assert.equal(res.locals.now.toMillis(), current.getTime());
    assert.equal(nextCalls, 1);
});

for (const value of ['nonsense', '']) {
    test(`a now of '${value}' is refused`, () => {
        const { res, nextCalls } = run({ now: value });

        assert.equal(res.statusCode, 400);
        assert.deepEqual(res.body, {
            error: "Invalid 'now' parameter",
            message: `The 'now' query parameter must be a valid ISO 8601 date-time string, e.g. 2025-04-03T19:15:00. Current value: '${value}'`
        });
        assert.equal(nextCalls, 0);
    });
}
