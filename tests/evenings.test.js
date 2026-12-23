import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { getEvenings } from '../evenings.js';

const at = (iso) => DateTime.fromISO(iso);

const MID_TERM = at('2026-12-01T17:30');
const AFTER_LAST_MEETING = at('2026-12-18T12:00');

const term = (id, startDate, endDate, sectionId = 7) => ({ id, sectionId, startDate, endDate });

const AUTUMN = term(1, '2026-09-01', '2026-12-20');
const SPRING = term(2, '2027-01-04', '2027-03-26');
const SUMMER = term(3, '2027-04-12', '2027-07-23');

const meeting = (eveningid, meetingdate, { starttime = '17:00:00', endtime = '18:00:00', sectionid = 7 } = {}) => ({
    eveningid,
    sectionid,
    meetingdate,
    starttime,
    endtime,
    title: `Evening ${eveningid}`,
    notesforparents: '',
    parentsrequired: '2'
});

const autumnMeetings = [meeting(11, '2026-11-26'), meeting(12, '2026-12-17')];
const springMeetings = [meeting(21, '2027-01-14'), meeting(22, '2027-01-07')];
const summerMeetings = [meeting(31, '2027-04-15')];

// `programmes` maps a term ID to its programme response, or to an Error to reject with
function fakeQueries(terms, programmes) {
    const calls = { programmes: [], details: [] };

    return {
        calls,
        getTerms: async () => terms,
        getProgramme: async (sectionId, termId) => {
            calls.programmes.push(termId);
            const programme = programmes[termId];
            if (programme instanceof Error) throw programme;
            return programme;
        },
        getProgrammeDetail: async (sectionId, termId, eveningId) => {
            calls.details.push(eveningId);
            return { items: [{ badgelinks: [`badge ${sectionId}/${termId}/${eveningId}`] }] };
        }
    };
}

const idsOf = (evenings) => evenings.map(evening => evening.id);

test('mid-term, returns the current term with badge links and leaves later terms alone', async () => {
    const queries = fakeQueries([AUTUMN, SPRING], { 1: { items: autumnMeetings }, 2: { items: springMeetings } });

    const evenings = await getEvenings(queries, MID_TERM);

    assert.deepEqual(idsOf(evenings), [11, 12]);
    assert.deepEqual(evenings.map(evening => evening.badgeLinks), [['badge 7/1/11'], ['badge 7/1/12']]);
    assert.deepEqual(queries.calls.programmes, [1]);
});

test('after the last meeting, also returns the first evening of next term', async () => {
    const queries = fakeQueries([AUTUMN, SPRING], { 1: { items: autumnMeetings }, 2: { items: springMeetings } });

    const evenings = await getEvenings(queries, AFTER_LAST_MEETING);

    assert.deepEqual(idsOf(evenings), [11, 12, 22]);
    assert.equal(evenings[2].termId, 2);
    assert.deepEqual(evenings[2].badgeLinks, ['badge 7/2/22']);
});

test('during the last meeting, returns it and the first evening of next term', async () => {
    const queries = fakeQueries([AUTUMN, SPRING], { 1: { items: autumnMeetings }, 2: { items: springMeetings } });

    const evenings = await getEvenings(queries, at('2026-12-17T17:30'));

    assert.deepEqual(idsOf(evenings), [11, 12, 22]);
});

test('between two terms, returns the first evening of next term', async () => {
    const queries = fakeQueries([AUTUMN, SPRING], { 1: { items: autumnMeetings }, 2: { items: springMeetings } });

    const evenings = await getEvenings(queries, at('2026-12-22T19:00'));

    assert.deepEqual(idsOf(evenings), [22]);
});

for (const [description, emptyProgramme] of [['an empty list', { items: [] }], ['no list', {}]]) {
    test(`skips a next term whose programme has ${description} of evenings`, async () => {
        const queries = fakeQueries([AUTUMN, SPRING, SUMMER],
            { 1: { items: autumnMeetings }, 2: emptyProgramme, 3: { items: summerMeetings } });

        const evenings = await getEvenings(queries, AFTER_LAST_MEETING);

        assert.deepEqual(idsOf(evenings), [11, 12, 31]);
    });
}

test('with no evenings in any later term, returns only the current term', async () => {
    const queries = fakeQueries([AUTUMN, SPRING], { 1: { items: autumnMeetings }, 2: { items: [] } });

    const evenings = await getEvenings(queries, AFTER_LAST_MEETING);

    assert.deepEqual(idsOf(evenings), [11, 12]);
});

test('looks ahead only for a section that has run out', async () => {
    const other = { sectionid: 8 };
    const queries = fakeQueries(
        [AUTUMN, SPRING, term(4, '2026-09-01', '2026-12-20', 8), term(5, '2027-01-04', '2027-03-26', 8)],
        {
            1: { items: autumnMeetings },
            2: { items: springMeetings },
            4: { items: [meeting(41, '2026-12-19', other)] },
            5: { items: [meeting(51, '2027-01-08', other)] }
        });

    const evenings = await getEvenings(queries, AFTER_LAST_MEETING);

    assert.deepEqual(idsOf(evenings), [11, 12, 22, 41]);
    assert.ok(!queries.calls.programmes.includes(5));
});

test('looking ahead requests one evening\'s details and stops at the term where it was found', async () => {
    const queries = fakeQueries([AUTUMN, SPRING, SUMMER],
        { 2: { items: springMeetings }, 3: { items: summerMeetings } });

    await getEvenings(queries, at('2026-12-22T19:00'));

    assert.deepEqual(queries.calls.programmes, [2]);
    assert.deepEqual(queries.calls.details, [22]);
});

test('uses the earliest later term when terms are supplied out of date order', async () => {
    const queries = fakeQueries([SUMMER, SPRING, AUTUMN],
        { 1: { items: [] }, 2: { items: springMeetings }, 3: { items: summerMeetings } });

    const evenings = await getEvenings(queries, AFTER_LAST_MEETING);

    assert.deepEqual(idsOf(evenings), [22]);
});

const untimed = { starttime: '00:00:00', endtime: '00:00:00' };

test('in a later term, prefers an evening with a set time to an earlier one at 00:00', async () => {
    const queries = fakeQueries([SPRING],
        { 2: { items: [meeting(23, '2027-01-07', untimed), meeting(24, '2027-01-14')] } });

    const evenings = await getEvenings(queries, AFTER_LAST_MEETING);

    assert.deepEqual(idsOf(evenings), [24]);
});

test('in a later term, uses an evening at 00:00 when there is nothing else', async () => {
    const queries = fakeQueries([SPRING], { 2: { items: [meeting(23, '2027-01-07', untimed)] } });

    const evenings = await getEvenings(queries, AFTER_LAST_MEETING);

    assert.deepEqual(idsOf(evenings), [23]);
});

test('gives a time left empty in OSM as midnight', async () => {
    const queries = fakeQueries([AUTUMN], {
        1: { items: [meeting(12, '2026-12-17', { starttime: null, endtime: '' })] }
    });

    const [evening] = await getEvenings(queries, MID_TERM);

    assert.equal(evening.startDateTime.toMillis(), at('2026-12-17T00:00').toMillis());
    assert.equal(evening.endDateTime.toMillis(), at('2026-12-17T00:00').toMillis());
});

test('passes the location through, with a blank one as null', async () => {
    const queries = fakeQueries([AUTUMN], {
        1: { items: [' Gheluvelt Park ', '  ', undefined].map((location, index) =>
            ({ ...meeting(11 + index, '2026-12-17'), location })) }
    });

    const evenings = await getEvenings(queries, MID_TERM);

    assert.deepEqual(evenings.map(evening => evening.location), ['Gheluvelt Park', null, null]);
});

test('returns a meeting on the evening of the term\'s last day', async () => {
    const queries = fakeQueries([AUTUMN], { 1: { items: [meeting(13, '2026-12-20')] } });

    const evenings = await getEvenings(queries, at('2026-12-20T17:30'));

    assert.deepEqual(idsOf(evenings), [13]);
});

test('rejects when a later term\'s programme cannot be fetched', async () => {
    const queries = fakeQueries([AUTUMN, SPRING],
        { 1: { items: autumnMeetings }, 2: new Error('OSM unavailable') });

    await assert.rejects(getEvenings(queries, AFTER_LAST_MEETING), /OSM unavailable/);
});
