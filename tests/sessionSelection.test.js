import test from 'node:test';
import assert from 'node:assert/strict';
import * as luxon from 'luxon';

// The browser has luxon as a global, so set it before the module reads it
globalThis.luxon = luxon;
const { selectSessions } = await import('../public/sessionSelection.js');

const DAY = '2026-09-08';
const at = (time, date = DAY) => luxon.DateTime.fromISO(`${date}T${time}`);

const session = (id, start, end, { sectionId = id, location = null, date = DAY } = {}) => ({
    id, sectionId, location, startDateTime: `${date}T${start}:00`, endDateTime: `${date}T${end}:00`
});
const untimed = (id, options) => session(id, '00:00', '00:00', options);

const currentIds = (evenings, time, date) =>
    selectSessions(evenings, at(time, date)).current.map(({ session }) => session.id);

const cubs = session(1, '17:00', '18:15');
const scouts = session(2, '18:00', '20:00');

test('with no sessions, nothing is current or next', () => {
    assert.deepEqual(selectSessions([], at('18:00')), { current: [], next: null });
});

test('with nothing running, the next is the first to come from any section', () => {
    const selected = selectSessions([scouts, cubs], at('12:00'));

    assert.deepEqual(selected.current, []);
    assert.equal(selected.next, cubs);
});

test('a handover shows both sessions while they overlap', () => {
    const evenings = [scouts, cubs];

    assert.deepEqual(currentIds(evenings, '17:30'), [1]);
    assert.deepEqual(currentIds(evenings, '18:10'), [1, 2]);
    assert.deepEqual(currentIds(evenings, '18:20'), [2]);
});

test('only two of three overlapping sessions are shown', () => {
    const third = session(3, '18:05', '19:00');

    assert.deepEqual(currentIds([third, scouts, cubs], '18:10'), [1, 2]);
});

test('a session elsewhere goes after one at the hut that started later', () => {
    const away = session(3, '16:00', '21:00', { location: 'Gheluvelt Park' });

    assert.deepEqual(currentIds([away, scouts], '18:30'), [2, 3]);
    assert.deepEqual(currentIds([away, cubs, scouts], '18:10'), [1, 2]);
    assert.deepEqual(currentIds([away], '18:10'), [3]);
});

test('a session without times shows all of its day and no other', () => {
    const evenings = [untimed(4)];

    assert.deepEqual(currentIds(evenings, '08:00'), [4]);
    assert.deepEqual(currentIds(evenings, '23:00'), [4]);
    assert.deepEqual(currentIds(evenings, '23:00', '2026-09-07'), []);
    assert.deepEqual(currentIds(evenings, '08:00', '2026-09-09'), []);
});

test('a session with a missing time counts as one without times', () => {
    const noEnd = { ...session(4, '18:00', '20:00'), endDateTime: null };

    assert.deepEqual(currentIds([noEnd], '08:00'), [4]);
});

test('a running timed session goes before one without times', () => {
    assert.deepEqual(currentIds([untimed(4), scouts], '18:30'), [2, 4]);
});

test('a session just ended shows beside one without times', () => {
    assert.deepEqual(currentIds([untimed(4), cubs], '18:20'), [1, 4]);
});

test('a session just ended gives way while another timed one runs', () => {
    assert.deepEqual(currentIds([cubs, scouts], '18:25'), [2]);
});

test('each current session gets the next one of its own section', () => {
    const later = (id, sectionId) => session(id, '18:00', '19:00', { sectionId, date: '2026-09-15' });
    const scoutsNext = later(5, 2);
    const cubsNext = later(6, 1);

    const { current, next } = selectSessions([cubs, scouts, scoutsNext, cubsNext], at('18:10'));

    assert.deepEqual(current.map(entry => entry.next), [cubsNext, scoutsNext]);
    assert.equal(next, null);
});

test('with one current session, the overall next is that section\'s next', () => {
    const otherSection = session(5, '19:00', '20:00', { sectionId: 9 });
    const cubsNext = session(6, '17:00', '18:00', { sectionId: 1, date: '2026-09-15' });

    const selected = selectSessions([cubs, otherSection, cubsNext], at('17:30'));

    assert.equal(selected.next, cubsNext);
    assert.equal(selected.current[0].next, cubsNext);
});

test('does not change the sessions given', () => {
    const evenings = [scouts, untimed(4), cubs];
    const original = structuredClone(evenings);

    selectSessions(evenings, at('18:10'));

    assert.deepEqual(evenings, original);
});
