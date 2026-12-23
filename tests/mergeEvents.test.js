import test from 'node:test';
import assert from 'node:assert/strict';
import mergeEvents from '../public/mergeEvents.js';

const event = (name, date, starttime = '10:00:00', eventid = name) => ({ eventid, name, date, starttime });
const namesOf = (events) => events.map(({ name }) => name);

test('merges lists soonest first, by date rather than by text', () => {
    const merged = mergeEvents([
        [event('b', '15/02/2026'), event('d', '01/03/2027')],
        [event('a', '28/01/2026'), event('c', '01/03/2026')]
    ]);

    assert.deepEqual(namesOf(merged), ['a', 'b', 'c', 'd']);
});

test('keeps the soonest five', () => {
    const list = (...days) => days.map(day => event(`${day}`, `0${day}/02/2026`));

    assert.deepEqual(namesOf(mergeEvents([list(6, 4, 2), list(5, 3, 1)])), ['1', '2', '3', '4', '5']);
});

test('lists a joint event once, even when each section has its own copy', () => {
    const merged = mergeEvents([
        [event('Camp', '01/02/2026', '10:00:00', 1)],
        [event('Camp', '01/02/2026', '10:00:00', 2)]
    ]);

    assert.equal(merged.length, 1);
});

test('keeps events that differ by name, date or start time', () => {
    const merged = mergeEvents([[
        event('Camp', '01/02/2026'), event('Hike', '01/02/2026'),
        event('Camp', '02/02/2026'), event('Camp', '01/02/2026', '14:00:00')
    ]]);

    assert.equal(merged.length, 4);
});

test('treats a missing list as empty', () => {
    assert.deepEqual(namesOf(mergeEvents([undefined, [event('a', '01/02/2026')], null])), ['a']);
});
