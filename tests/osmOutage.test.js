import test from 'node:test';
import assert from 'node:assert/strict';
import { OsmOutage } from '../osmOutage.js';

const at = (minute, second = 0) => new Date(Date.UTC(2026, 0, 15, 14, minute, second));

function failedAt(time) {
    const outage = new OsmOutage();
    outage.recordFailure(time, outage.successes);
    return outage;
}

test('an outage lasts for 30 seconds after a failure', () => {
    assert.equal(new OsmOutage().isOngoing(at(5)), false);

    const outage = failedAt(at(5));

    assert.equal(outage.isOngoing(at(5)), true);
    assert.equal(outage.isOngoing(at(5, 29)), true);
    assert.equal(outage.isOngoing(at(5, 30)), false);
});

test('an outage ends at the next quarter hour', () => {
    const outage = failedAt(at(29, 55));

    assert.equal(outage.isOngoing(at(29, 59)), true);
    assert.equal(outage.isOngoing(at(30)), false);
});

test('there is no outage before the time of the failure', () => {
    assert.equal(failedAt(at(5, 10)).isOngoing(at(5, 9)), false);
});

test('a success ends an outage', () => {
    const outage = failedAt(at(5));

    outage.recordSuccess();

    assert.equal(outage.isOngoing(at(5)), false);
});

test('a failure is ignored if there was a success while it was being tried', () => {
    const outage = new OsmOutage();
    const successesBefore = outage.successes;

    outage.recordSuccess();
    outage.recordFailure(at(5), successesBefore);

    assert.equal(outage.isOngoing(at(5)), false);
});
