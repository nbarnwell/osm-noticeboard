import test from 'node:test';
import assert from 'node:assert/strict';
import * as luxon from 'luxon';

// The browser has luxon as a global, so set it before the modules read it
globalThis.luxon = luxon;
const { boardAddress } = await import('../public/boardLink.js');
const { selectSessions } = await import('../public/sessionSelection.js');

const DATE = '2027-01-12';

// A session as the session summary API gives it
const session = (startTime, endTime) => ({ date: DATE, startTime, endTime });

// The same session as the board gets it, with a time that isn't set as midnight
const evening = (id, { date, startTime, endTime }) => ({
    id,
    sectionId: String(id),
    location: null,
    startDateTime: `${date}T${startTime ?? '00:00'}:00`,
    endDateTime: `${date}T${endTime ?? '00:00'}:00`
});

const timeOf = (address) => new URL(address, 'http://board/').searchParams.get('now');

function boardAt(linked, evenings) {
    const { current, next } = selectSessions(evenings, luxon.DateTime.fromISO(timeOf(boardAddress(linked))));
    return { current: current.map(({ session }) => session.id), next: next?.id ?? null };
}

for (const [description, startTime, endTime, time] of [
    ['finishes after it starts', '18:30', '20:00', '18:31'],
    ['finishes as it starts', '19:00', '19:00', '19:00'],
    ['finishes before it starts', '18:30', '09:00', '18:29'],
    ['has no finish time', '18:30', null, '18:30'],
    ['has no start time', null, '20:00', '12:00'],
    ['has no times', null, null, '12:00']
]) {
    test(`a session that ${description} links to ${time}`, () => {
        assert.equal(boardAddress(session(startTime, endTime)), `./?now=${DATE}T${time}`);
    });
}

for (const [description, startTime, endTime] of [
    ['finishing after it starts', '18:30', '20:00'],
    ['lasting one minute', '18:30', '18:31'],
    ['finishing as it starts', '19:00', '19:00'],
    ['with no finish time', '18:30', null],
    ['with no start time', null, '20:00'],
    ['with no times', null, null]
]) {
    test(`the board shows a session ${description} as on now`, () => {
        const linked = session(startTime, endTime);

        assert.deepEqual(boardAt(linked, [evening(1, linked)]).current, [1]);
    });
}

test('the board shows a session finishing before it starts as next', () => {
    const linked = session('18:30', '09:00');

    assert.deepEqual(boardAt(linked, [evening(1, linked)]), { current: [], next: 1 });
});

test('of two sessions back to back, only the linked one is on', () => {
    const first = session('17:00', '18:30');
    const second = session('18:30', '20:00');
    const evenings = [evening(1, first), evening(2, second)];

    assert.deepEqual(boardAt(first, evenings).current, [1]);
    assert.deepEqual(boardAt(second, evenings).current, [2]);
});
