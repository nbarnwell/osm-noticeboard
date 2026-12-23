import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getAllSections, getSection } from '../sections.js';

const SECTION = { id: 7, groupName: '1st Testville Scout Group', sectionType: 'cubs', meetingDay: 'Monday' };
const NAMES = { id: 7, groupName: '1st Testville', sectionName: 'Otter Pack' };

// `names` is what getSectionNames returns, or an Error to reject with
function fakeQueries(names, { sections = [SECTION] } = {}) {
    const calls = { names: 0 };

    return {
        calls,
        getSections: async () => {
            if (sections instanceof Error) throw sections;
            return sections;
        },
        getSectionNames: async () => {
            calls.names++;
            if (names instanceof Error) throw names;
            return names;
        }
    };
}

test('the names are used when they load', async () => {
    const section = await getSection(fakeQueries([NAMES]), 7);

    assert.deepEqual(section, { ...SECTION, groupName: '1st Testville', sectionName: 'Otter Pack' });
});

for (const [description, names] of [['cannot be loaded', new Error('OSM unavailable')], ['have no entry for it', []]]) {
    test(`a section is still returned when the names ${description}`, async (t) => {
        t.mock.method(console, 'warn', () => {});

        const section = await getSection(fakeQueries(names), 7);

        assert.deepEqual(section, { ...SECTION, sectionName: undefined });
    });
}

test('an unknown ID gives null without requesting the names', async () => {
    const queries = fakeQueries([NAMES]);

    assert.equal(await getSection(queries, 8), null);
    assert.equal(queries.calls.names, 0);
});

test('a failure to load the sections is thrown', async () => {
    const queries = fakeQueries([NAMES], { sections: new Error('OSM unavailable') });

    await assert.rejects(getSection(queries, 7), /OSM unavailable/);
});

const BEAVERS = { id: 8, groupName: '1st Testville Scout Group', sectionType: 'beavers', meetingDay: 'Tuesday' };

test('every section is returned with its names, which are requested once', async () => {
    const queries = fakeQueries([NAMES], { sections: [SECTION, BEAVERS] });

    const sections = await getAllSections(queries);

    assert.deepEqual(sections, [
        { ...SECTION, groupName: '1st Testville', sectionName: 'Otter Pack' },
        { ...BEAVERS, sectionName: undefined }
    ]);
    assert.equal(queries.calls.names, 1);
});

test('every section is still returned when the names cannot be loaded', async (t) => {
    const warn = t.mock.method(console, 'warn', () => {});

    const sections = await getAllSections(fakeQueries(new Error('OSM unavailable')));

    assert.deepEqual(sections, [{ ...SECTION, sectionName: undefined }]);
    assert.equal(warn.mock.calls[0].arguments[0], 'Showing sections without their names: OSM unavailable');
});
