import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DateTime } from 'luxon';
import { getSessionSummary } from '../sessionSummary.js';

const at = (iso) => DateTime.fromISO(iso);

// A Wednesday. Its week starts on Monday 2027-01-11.
const NOW = at('2027-01-13T12:00');

const section = (id, { sectionType = 'cubs', meetingDay = 'Tue' } = {}) =>
    ({ id, groupName: '1st Testville', sectionType, meetingDay });

const term = (id, startDate, endDate, sectionId = 7, name = `Term ${id}`) => ({ id, sectionId, name, startDate, endDate });

const SPRING = term(2, '2027-01-04', '2027-01-31');

// OSM gives a session's section ID as text
const meeting = (meetingdate, { starttime = '18:30:00', endtime = '20:00:00', sectionid = '7', title = 'Knots' } = {}) => ({
    eveningid: meetingdate,
    sectionid,
    meetingdate,
    starttime,
    endtime,
    title,
    location: 'Gheluvelt Park',
    notesforparents: 'Bring a coat',
    parentsrequired: '2'
});

// `programmes` maps a term ID to its meetings, or to an Error to reject with
function fakeQueries({ terms = [SPRING], programmes = {}, sections = [section(7)], names = [] } = {}) {
    const calls = { programmes: [], details: 0 };

    return {
        calls,
        getTerms: async () => terms,
        getSections: async () => sections,
        getSectionNames: async () => names,
        getProgramme: async (sectionId, termId) => {
            calls.programmes.push(termId);
            const meetings = programmes[termId] ?? [];
            if (meetings instanceof Error) throw meetings;
            return { items: meetings };
        },
        getProgrammeDetail: async () => {
            calls.details++;
        }
    };
}

const summarise = (options, now = NOW, termStartDate) => getSessionSummary(fakeQueries(options), now, termStartDate);
const statuses = (summary, index = 0) => summary.weeks.map(week => week.sections[index].status);
const sessionsOf = (summary) => summary.weeks.flatMap(week => week.sections.flatMap(entry => entry.sessions));
const warningsOf = (summary) => sessionsOf(summary).map(session => session.warnings);

test('weeks run from the one in which the term starts to the one in which it ends', async () => {
    const summary = await summarise({
        terms: [term(1, '2027-01-06', '2027-02-09'), term(2, '2027-01-04', '2027-01-31', 8)],
        sections: [section(7), section(8)]
    });

    assert.deepEqual(summary.weeks.map(week => week.start),
        ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08']);
});

test('weeks already gone are included, and only the current week is marked', async () => {
    for (const now of ['2027-01-11T00:00', '2027-01-17T23:00']) {
        const summary = await summarise({ programmes: { 2: [meeting('2027-01-05')] } }, at(now));

        assert.deepEqual(statuses(summary), ['planned', 'none', 'none', 'none']);
        assert.deepEqual(summary.weeks.map(week => week.isThisWeek), [false, true, false, false]);
    }
});

test('a week with every section outside the term is dropped', async () => {
    // Starts on a Sunday, and the section meets on Tuesdays
    const summary = await summarise({ terms: [term(1, '2027-02-14', '2027-02-23')] });

    assert.deepEqual(summary.weeks.map(week => week.start), ['2027-02-15', '2027-02-22']);
});

test('a week with no session is none, and any session makes it planned', async () => {
    const summary = await summarise({ programmes: { 2: [meeting('2027-01-23')] } });

    assert.deepEqual(statuses(summary), ['none', 'none', 'planned', 'none']);
});

test('a term that ended earlier this week has given way to the next', async () => {
    const summary = await summarise({ terms: [term(1, '2026-12-01', '2027-01-11'), term(2, '2027-02-01', '2027-02-28')] });

    assert.equal(summary.term.name, 'Term 2');
});

test('terms of a section that fall in one group are both used', async () => {
    const summary = await summarise({
        terms: [term(1, '2027-01-04', '2027-01-12'), term(2, '2027-01-08', '2027-01-17')],
        programmes: {
            1: [meeting('2027-01-05', { title: 'First' })],
            2: [meeting('2027-01-12', { title: 'Second' })]
        }
    });

    assert.deepEqual(sessionsOf(summary).map(session => session.title), ['First', 'Second']);
});

test('at the end of term, a section whose day is after it is not missing a session', async () => {
    const summary = await summarise({
        terms: [term(1, '2027-01-04', '2027-01-20'), term(2, '2027-01-04', '2027-01-20', 8)],
        sections: [section(7, { meetingDay: 'Thu' }), section(8, { meetingDay: 'Wed' })]
    });

    assert.deepEqual(statuses(summary, 0), ['none', 'none', 'outsideTerm']);
    assert.deepEqual(statuses(summary, 1), ['none', 'none', 'none']);
});

test('with no usual day, a week is in term if any of its days is', async () => {
    const summary = await summarise({
        terms: [term(1, '2027-01-17', '2027-03-02'), term(2, '2027-01-17', '2027-01-18', 8), term(3, '2027-02-01', '2027-02-02', 8)],
        sections: [section(7), section(8, { meetingDay: null })]
    });

    assert.deepEqual(statuses(summary, 1),
        ['none', 'none', 'outsideTerm', 'none', 'outsideTerm', 'outsideTerm', 'outsideTerm', 'outsideTerm']);
});

test('a session on an unusual day is flagged', async () => {
    const summary = await summarise({
        programmes: { 2: [meeting('2027-01-14')] },
        sections: [section(7, { meetingDay: 'tue' })]
    });

    assert.deepEqual(warningsOf(summary), [['Not on the usual day (Tue)']]);
});

test('an extra session is not flagged when there is one on the usual day', async () => {
    const summary = await summarise({ programmes: { 2: [meeting('2027-01-16'), meeting('2027-01-12')] } });

    assert.deepEqual(warningsOf(summary), [[], []]);
});

for (const meetingDay of [undefined, '', 'Monday']) {
    test(`a meeting day of ${JSON.stringify(meetingDay)} is unknown and gives no day warnings`, async () => {
        const summary = await summarise({
            programmes: { 2: [meeting('2027-01-14')] },
            sections: [section(7, { meetingDay: meetingDay ?? null })]
        });

        assert.deepEqual(warningsOf(summary), [[]]);
    });
}

for (const [starttime, endtime, warnings, times] of [
    ['00:00:00', '00:00:00', ['No start or finish time'], [null, null]],
    [null, '', ['No start or finish time'], [null, null]],
    ['', '20:00:00', ['No start time'], [null, '20:00']],
    ['18:30:00', null, ['No finish time'], ['18:30', null]],
    ['18:30:00', '18:30:00', ['Finishes at or before its start time'], ['18:30', '18:30']],
    ['18:30:00', '09:00:00', ['Finishes at or before its start time'], ['18:30', '09:00']],
    ['18:30:00', '20:00:00', [], ['18:30', '20:00']]
]) {
    test(`times of ${JSON.stringify([starttime, endtime])} give ${JSON.stringify(warnings)}`, async () => {
        const summary = await summarise({ programmes: { 2: [meeting('2027-01-12', { starttime, endtime })] } });
        const [session] = sessionsOf(summary);

        assert.deepEqual(session.warnings, warnings);
        assert.deepEqual([session.startTime, session.endTime], times);
    });
}

test('a session can have both a day and a time warning', async () => {
    const summary = await summarise({ programmes: { 2: [meeting('2027-01-14', { endtime: null })] } });

    assert.deepEqual(warningsOf(summary), [['Not on the usual day (Tue)', 'No finish time']]);
});

test('sessions are in order of start time', async () => {
    const summary = await summarise({
        programmes: { 2: [meeting('2027-01-12', { title: 'Later' }), meeting('2027-01-12', { title: 'Earlier', starttime: '10:00:00' })] }
    });

    assert.deepEqual(sessionsOf(summary).map(session => session.title), ['Earlier', 'Later']);
});

test('leaves out sections without the term, and requests only its programmes', async () => {
    const queries = fakeQueries({
        terms: [term(1, '2026-09-01', '2026-12-20'), SPRING, term(3, '2026-09-01', '2026-12-20', 8)],
        sections: [section(7), section(8), section(9)]
    });

    const summary = await getSessionSummary(queries, NOW);

    assert.deepEqual(summary.sections.map(entry => entry.id), [7]);
    assert.deepEqual(queries.calls.programmes, [2]);
});

test('with no terms, there is no term, sections or weeks', async () => {
    assert.deepEqual(await summarise({ terms: [] }),
        { term: null, previous: null, next: null, sections: [], weeks: [] });
});

const AUTUMN = term(1, '2026-10-26', '2026-12-18');
const SUMMER = term(3, '2027-04-12', '2027-05-28');
const THREE_TERMS = [SUMMER, AUTUMN, SPRING];

for (const [description, now, expected] of [
    ['the current term', '2027-01-13', 'Term 2'],
    ['the current term on its last day', '2027-01-31T20:00', 'Term 2'],
    ['the next term between terms', '2027-02-10', 'Term 3'],
    ['the last term after they have all ended', '2027-08-01', 'Term 3']
]) {
    test(`opens on ${description}`, async () => {
        const summary = await summarise({ terms: THREE_TERMS }, at(now));

        assert.equal(summary.term.name, expected);
    });
}

test('the start date selects a term, with links to the ones either side', async () => {
    const summary = await summarise({ terms: THREE_TERMS }, NOW, '2027-01-04');

    assert.deepEqual(summary.term, { name: 'Term 2', start: '2027-01-04', end: '2027-01-31' });
    assert.deepEqual(summary.previous, { name: 'Term 1', start: '2026-10-26' });
    assert.deepEqual(summary.next, { name: 'Term 3', start: '2027-04-12' });
});

test('there is no link past either end', async () => {
    assert.equal((await summarise({ terms: THREE_TERMS }, NOW, '2026-10-26')).previous, null);
    assert.equal((await summarise({ terms: THREE_TERMS }, NOW, '2027-04-12')).next, null);
});

test('an unknown start date gives the current term', async () => {
    const summary = await summarise({ terms: THREE_TERMS }, NOW, '2020-01-01');

    assert.equal(summary.term.name, 'Term 2');
});

test('terms that differ by a few days or by name are grouped, named after the first', async () => {
    const summary = await summarise({
        terms: [term(2, '2027-01-07', '2027-02-05', 8, 'Spring'), term(1, '2027-01-04', '2027-01-31', 7, 'Winter')],
        sections: [section(7), section(8)]
    });

    assert.deepEqual(summary.term, { name: 'Winter', start: '2027-01-04', end: '2027-02-05' });
    assert.equal(summary.previous, null);
    assert.equal(summary.next, null);
    assert.equal(summary.sections.length, 2);
});

test('terms with the same name in different years stay apart', async () => {
    const summary = await summarise({
        terms: [term(1, '2026-01-05', '2026-02-13', 7, 'Winter'), term(2, '2027-01-04', '2027-02-12', 7, 'Winter')]
    });

    assert.deepEqual(summary.previous, { name: 'Winter', start: '2026-01-05' });
});

test('a term that ended over a year ago is not offered', async () => {
    const terms = [term(1, '2025-09-01', '2026-01-13'), term(3, '2025-06-01', '2025-07-20'), SPRING];

    const summary = await summarise({ terms });
    const old = await summarise({ terms }, NOW, '2025-06-01');

    assert.equal(summary.previous.start, '2025-09-01');
    assert.equal((await summarise({ terms }, NOW, '2025-09-01')).previous, null);
    assert.equal(old.term.name, 'Term 2');
});

test('in a week split between terms, a session is not unusual when the usual day is in the other term', async () => {
    // Meets on Tuesdays. The first term ends on Wednesday the 13th and the next starts on Thursday.
    const terms = [term(1, '2027-01-04', '2027-01-13'), term(2, '2027-01-14', '2027-02-12')];
    const programmes = { 1: [meeting('2027-01-12')], 2: [meeting('2027-01-16')] };

    const summary = await summarise({ terms, programmes }, NOW, '2027-01-14');

    assert.deepEqual(warningsOf(summary), [[]]);
});

test('sections are in order of age then name, falling back to the type and then the ID', async () => {
    const types = [[1, undefined], [2, 'explorers'], [3, 'cubs'], [4, 'cubs'], [5, 'beavers'], [6, 'earlyyears'], [7, 'scouts'], [8, 'adults']];
    const summary = await summarise({
        terms: types.map(([id]) => term(id, '2027-01-04', '2027-01-31', id)),
        sections: types.map(([id, sectionType]) => ({ ...section(id), sectionType })),
        names: [{ id: 3, sectionName: 'Wolf Pack' }, { id: 4, sectionName: 'Otter Pack' }]
    });
    const order = [6, 5, 4, 3, 7, 2, 8, 1];

    assert.deepEqual(summary.sections.map(entry => entry.name),
        ['Squirrels', 'Beavers', 'Otter Pack', 'Wolf Pack', 'Scouts', 'Explorers', 'Adults', 'Section 1']);
    assert.deepEqual(summary.weeks[0].sections.map(entry => entry.sectionId), order);
});

test('returns only what the page shows, matching a session to its term\'s section', async () => {
    const queries = fakeQueries({
        terms: [term(1, '2027-01-11', '2027-01-17')],
        programmes: { 1: [meeting('2027-01-12')] },
        names: [{ id: 7, sectionName: 'Tiger Pack' }]
    });

    const summary = await getSessionSummary(queries, NOW);

    assert.deepEqual(summary, {
        term: { name: 'Term 1', start: '2027-01-11', end: '2027-01-17' },
        previous: null,
        next: null,
        sections: [{ id: 7, name: 'Tiger Pack', typeName: 'Cubs' }],
        weeks: [{
            start: '2027-01-11',
            isThisWeek: true,
            sections: [{
                sectionId: 7,
                status: 'planned',
                sessions: [{ date: '2027-01-12', title: 'Knots', startTime: '18:30', endTime: '20:00', onNow: false, warnings: [] }]
            }]
        }]
    });
    assert.equal(queries.calls.details, 0);
});

test('rejects if one programme cannot be loaded', async () => {
    await assert.rejects(
        summarise({ terms: [SPRING, term(3, '2027-01-05', '2027-02-28')], programmes: { 3: new Error('OSM unavailable') } }),
        /OSM unavailable/);
});

for (const [sectionType, sectionName, typeName] of [
    ['cubs', 'Tiger Pack', 'Cubs'],
    ['earlyyears', 'Acorn Drey', 'Squirrels'],
    ['explorers', ' EXPLORERS ', null],
    [undefined, 'Tiger Pack', null]
]) {
    test(`a ${sectionType} section called ${JSON.stringify(sectionName)} has the type name ${typeName}`, async () => {
        const summary = await summarise({
            sections: [{ ...section(7), sectionType }],
            names: [{ id: 7, sectionName }]
        });

        assert.equal(summary.sections[0].typeName, typeName);
    });
}

for (const [description, now, onNow] of [
    ['just before the start', '2027-01-12T18:29:59', false],
    ['at the start', '2027-01-12T18:30', true],
    ['during it', '2027-01-12T19:15', true],
    ['at the finish', '2027-01-12T20:00', true],
    ['just after the finish', '2027-01-12T20:00:01', false],
    ['at the same time on another day', '2027-01-13T19:15', false]
]) {
    test(`onNow is ${onNow} ${description}`, async () => {
        const summary = await summarise({ programmes: { 2: [meeting('2027-01-12')] } }, at(now));

        assert.equal(sessionsOf(summary)[0].onNow, onNow);
    });
}

for (const [starttime, endtime] of [
    [null, '20:00:00'], ['18:30:00', ''], ['00:00:00', '00:00:00'], ['18:30:00', '18:30:00'], ['18:30:00', '09:00:00']
]) {
    test(`onNow is false with times of ${JSON.stringify([starttime, endtime])}`, async () => {
        const options = { programmes: { 2: [meeting('2027-01-12', { starttime, endtime })] } };

        const summary = await summarise(options, at('2027-01-12T18:30'));

        assert.equal(sessionsOf(summary)[0].onNow, false);
    });
}
