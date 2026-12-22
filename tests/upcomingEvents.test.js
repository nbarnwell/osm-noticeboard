import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { selectUpcomingEvents } from '../upcomingEvents.js';

const NOW = DateTime.fromISO('2026-01-14T19:10');
const TERM_START = '2026-01-05';

const eventsOn = (...dates) => dates.map(date => ({ date }));
const select = (events) => selectUpcomingEvents(events, TERM_START, NOW);
const datesOf = (events) => events.map(event => event.date);

test('returns events soonest first, by date rather than by text', () => {
    const selected = select(eventsOn('01/03/2026', '15/02/2026', '28/01/2026'));

    assert.deepEqual(datesOf(selected), ['28/01/2026', '15/02/2026', '01/03/2026']);
});

test('keeps the soonest five, even when the soonest is supplied last', () => {
    const selected = select(eventsOn(
        '06/02/2026', '05/02/2026', '04/02/2026', '03/02/2026', '02/02/2026', '01/02/2026', '20/01/2026'));

    assert.deepEqual(datesOf(selected),
        ['20/01/2026', '01/02/2026', '02/02/2026', '03/02/2026', '04/02/2026']);
});

test('includes an event today and excludes one yesterday', () => {
    const selected = select(eventsOn('13/01/2026', '14/01/2026'));

    assert.deepEqual(datesOf(selected), ['14/01/2026']);
});

test('includes an event six months after the term starts and excludes the day after', () => {
    const selected = select(eventsOn('06/07/2026', '05/07/2026'));

    assert.deepEqual(datesOf(selected), ['05/07/2026']);
});

test('keeps events on the same date in the order supplied', () => {
    const selected = select([
        { name: 'first', date: '01/02/2026' },
        { name: 'second', date: '01/02/2026' },
        { name: 'sooner', date: '20/01/2026' },
        { name: 'third', date: '01/02/2026' },
    ]);

    assert.deepEqual(selected.map(event => event.name), ['sooner', 'first', 'second', 'third']);
});

test('leaves out an event with an unreadable date without disturbing the rest', () => {
    const selected = select(eventsOn('01/03/2026', '', '28/01/2026'));

    assert.deepEqual(datesOf(selected), ['28/01/2026', '01/03/2026']);
});

test('returns the original event objects and does not change the input', () => {
    const events = eventsOn('01/03/2026', '28/01/2026');
    const original = [...events];

    const selected = select(events);

    assert.deepEqual(events, original);
    assert.equal(selected[0], original[1]);
});
