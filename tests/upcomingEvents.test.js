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

test('copies the event\'s fields and does not change the input', () => {
    const events = [{ name: 'Camp', date: '28/01/2026' }];
    const original = structuredClone(events);

    const selected = select(events);

    assert.deepEqual(events, original);
    assert.deepEqual(selected, [{ name: 'Camp', date: '28/01/2026', ongoing: false }]);
});

// A weekend from Friday 18:00 to Sunday 14:00
const camp = { date: '10/07/2026', enddate: '12/07/2026', starttime: '18:00:00', endtime: '14:00:00' };

// Whether the event is listed at `when`, and if so whether it is under way
function stateAt(event, when) {
    const [selected] = selectUpcomingEvents([event], '2026-04-13', DateTime.fromISO(when));
    return selected ? (selected.ongoing ? 'on' : 'coming') : 'gone';
}

const assertStates = (event, expected) => {
    for (const [when, state] of Object.entries(expected)) {
        assert.equal(stateAt(event, when), state, when);
    }
};

test('an event over several days stays until it ends, and is ongoing while on', () => {
    assertStates(camp, {
        '2026-07-10T17:59': 'coming',
        '2026-07-10T18:00': 'on',
        '2026-07-11T12:00': 'on',
        '2026-07-12T13:59': 'on',
        '2026-07-12T14:00': 'on',
        '2026-07-12T14:01': 'gone'
    });
});

test('without an end date, or with one before the start, an event ends the day it starts', () => {
    for (const enddate of [null, '', '09/07/2026']) {
        assertStates({ ...camp, enddate, endtime: '20:00:00' }, {
            '2026-07-10T19:59': 'on',
            '2026-07-10T20:01': 'gone'
        });
    }
});

test('without an end time, or with 00:00, an event ends at the end of its last day', () => {
    for (const endtime of [null, '', '00:00:00']) {
        assertStates({ ...camp, endtime }, {
            '2026-07-12T23:59': 'on',
            '2026-07-13T00:00': 'gone'
        });
    }
});

test('an end that is not after the start is taken as the end of the day', () => {
    for (const endtime of ['18:00:00', '09:00:00']) {
        assertStates({ ...camp, enddate: '10/07/2026', endtime }, {
            '2026-07-10T23:59': 'on',
            '2026-07-11T00:00': 'gone'
        });
    }
});

test('without a start time, an event is under way from the start of its first day', () => {
    assertStates({ ...camp, starttime: null }, {
        '2026-07-09T23:59': 'coming',
        '2026-07-10T00:00': 'on'
    });
});
