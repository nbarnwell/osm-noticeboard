import test from 'node:test';
import assert from 'node:assert/strict';
import * as luxon from 'luxon';

// Just enough of the browser and Knockout to run the page script in Node
function observable(initial) {
    let value = initial;
    return (...args) => {
        if (args.length === 0) return value;
        value = args[0];
    };
}

function observableArray(initial = []) {
    const array = observable(initial);
    array.push = (item) => array().push(item);
    return array;
}

let onContentLoaded;

globalThis.luxon = luxon;
globalThis.window = { location: { origin: 'http://localhost:3000', search: '' } };
globalThis.document = {
    addEventListener(name, handler) {
        if (name === 'DOMContentLoaded') onContentLoaded = handler;
    }
};

// Imported here rather than at the top, because the script uses the globals as soon as it runs
await import('../public/index.js');

function fakeElement() {
    const listeners = {};
    return {
        style: {},
        textContent: '',
        listeners,
        addEventListener(name, handler) { listeners[name] = handler; }
    };
}

const reply = (status, data, headers = {}) => ({
    headers: new Headers(headers),
    ok: status === 200,
    status,
    statusText: status === 200 ? 'OK' : 'Internal Server Error',
    json: async () => data,
    text: async () => ''
});

const flush = () => new Promise((resolve) => setImmediate(resolve));

// Five minutes before a quarter hour, during the only session
const START = new Date(2026, 0, 14, 19, 10);
const UNTIL_REFRESH = 5 * 60 * 1000;

const session = {
    id: 1,
    sectionId: '7',
    termId: 3,
    title: 'Knots',
    startDateTime: '2026-01-14T18:30:00',
    endDateTime: '2026-01-14T20:00:00',
    badgeLinks: []
};

// A fresh page and server for each test. `failing` maps a URL path to 'http' or 'network'.
function setup(t) {
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: START });
    for (const method of ['log', 'error']) {
        t.mock.method(console, method, () => {});
    }

    const page = {
        clock: fakeElement(),
        timestamp: fakeElement(),
        viewModel: null,
        evenings: [session],
        failing: {},
        staleSince: {},
        requests: [],
        nowParams: {},
        events: [],
        otherEvents: [],
        section: { id: 7, groupName: '1ST TEST', sectionName: 'CUBS', sectionType: 'cubs' }
    };

    globalThis.ko = {
        observable,
        observableArray,
        computed: (read) => () => read(),
        applyBindings(viewModel) {
            assert.equal(page.viewModel, null, 'bindings applied twice');
            page.viewModel = viewModel;
        }
    };

    document.body = { style: {} };
    document.getElementById = (id) => ({ 'page-clock': page.clock, 'page-timestamp': page.timestamp })[id] ?? null;

    const responses = {
        '/api/background': { url: '/images/background.jpg' },
        '/api/sections/7': page.section,
        '/api/sections/7/terms/3/events': page.events,
        '/api/sections/8': { id: 8, groupName: '1ST TEST', sectionName: 'SCOUTS', sectionType: 'scouts' },
        '/api/sections/8/terms/5/events': page.otherEvents
    };

    t.mock.method(globalThis, 'fetch', async (url) => {
        const { pathname, searchParams } = new URL(url);
        page.requests.push(pathname);
        page.nowParams[pathname] = searchParams.get('now');
        if (page.failing[pathname] === 'network') throw new TypeError('Failed to fetch');
        if (page.failing[pathname] === 'http') return reply(500);
        const data = pathname === '/api/evenings' ? page.evenings : responses[pathname];
        const staleSince = page.staleSince[pathname];
        return reply(200, structuredClone(data), staleSince ? { 'OSM-Data-As-Of': staleSince } : {});
    });

    return page;
}

async function refresh(t) {
    t.mock.timers.tick(UNTIL_REFRESH);
    await flush();
}

function assertStartedWithoutData(page) {
    assert.ok(page.viewModel, 'bindings were not applied');
    assert.match(page.clock.textContent, /^14\/01\/2026 19:10:00$/);
    assert.deepEqual(page.viewModel.currentSessions(), []);
    assert.equal(page.timestamp.textContent, '');
}

function assertLoaded(page) {
    assert.equal(page.viewModel.currentSessions()[0]?.title(), 'Knots');
    assert.match(page.timestamp.textContent, /^Loaded: /);
}

test('the page still starts when the first load gets an HTTP 500', async (t) => {
    const page = setup(t);
    page.failing['/api/evenings'] = 'http';

    await onContentLoaded();

    assertStartedWithoutData(page);
});

test('the next quarter-hour refresh recovers from a failed first load', async (t) => {
    const page = setup(t);
    page.failing['/api/evenings'] = 'http';
    await onContentLoaded();

    page.failing = {};
    await refresh(t);

    assertLoaded(page);
});

test('the page still starts when the first load cannot reach the server', async (t) => {
    const page = setup(t);
    page.failing['/api/evenings'] = 'network';

    await onContentLoaded();

    assertStartedWithoutData(page);
});

test('a failure part way through the first load is recovered by a later refresh', async (t) => {
    const page = setup(t);
    page.failing['/api/sections/7'] = 'http';

    await onContentLoaded();
    assertStartedWithoutData(page);

    page.failing = {};
    await refresh(t);

    assertLoaded(page);
});

test('clicking the timestamp reloads after a failed first load', async (t) => {
    const page = setup(t);
    page.failing['/api/evenings'] = 'http';
    await onContentLoaded();

    page.failing = {};
    await page.timestamp.listeners.click();

    assertLoaded(page);
});

test('a successful first load shows the data without waiting for a refresh', async (t) => {
    const page = setup(t);

    await onContentLoaded();

    assertLoaded(page);
    assert.equal(page.requests.filter((path) => path === '/api/evenings').length, 1);
    assert.equal(document.body.style.backgroundImage, "url('/images/background.jpg')");
});

// Compared as instants, because the page adds milliseconds and an offset
function assertDataRequestedFor(page, expected) {
    for (const path of ['/api/evenings', '/api/sections/7/terms/3/events']) {
        assert.equal(Date.parse(page.nowParams[path]), expected.getTime(), path);
    }
}

test('the sessions and events are both requested for the time in the page address', async (t) => {
    const page = setup(t);
    window.location.search = '?now=2026-01-14T18:45:00';
    t.after(() => { window.location.search = ''; });

    await onContentLoaded();

    assertDataRequestedFor(page, new Date(2026, 0, 14, 18, 45));
});

test('without a time in the page address, both are requested for the current time', async (t) => {
    const page = setup(t);

    await onContentLoaded();

    assertDataRequestedFor(page, START);
});

// The page is loaded at 19:10
const sessionBetween = (title, startDateTime, endDateTime, overrides = {}) =>
    ({ ...session, title, startDateTime, endDateTime, ...overrides });

const nextTerm = sessionBetween('Next term', '2027-01-07T18:30:00', '2027-01-07T20:00:00', { id: 2, termId: 4 });

test('an only session in a later term is shown as next, with its section\'s events', async (t) => {
    const page = setup(t);
    page.evenings = [{ ...nextTerm }];

    await onContentLoaded();

    assert.deepEqual(page.viewModel.currentSessions(), []);
    assert.equal(page.viewModel.nextSession()?.title(), 'Next term');
    assert.ok(page.requests.includes('/api/sections/7/terms/4/events'));
});

test('a session that ended 10 minutes ago is still the current one', async (t) => {
    const page = setup(t);
    page.evenings = [sessionBetween('Ended', '2026-01-14T18:00:00', '2026-01-14T19:00:00'), nextTerm];

    await onContentLoaded();

    assert.equal(page.viewModel.currentSessions()[0]?.title(), 'Ended');
});

test('a session that ended 16 minutes ago gives way to the next one', async (t) => {
    const page = setup(t);
    page.evenings = [sessionBetween('Ended', '2026-01-14T18:00:00', '2026-01-14T18:54:00'), nextTerm];

    await onContentLoaded();

    assert.deepEqual(page.viewModel.currentSessions(), []);
    assert.equal(page.viewModel.nextSession()?.title(), 'Next term');
});

test('a session that has started takes over from one that ended 5 minutes ago', async (t) => {
    const page = setup(t);
    page.evenings = [
        sessionBetween('Ended', '2026-01-14T18:00:00', '2026-01-14T19:05:00'),
        sessionBetween('Running', '2026-01-14T19:00:00', '2026-01-14T20:30:00', { id: 3 })
    ];

    await onContentLoaded();

    assert.equal(page.viewModel.currentSessions()[0]?.title(), 'Running');
});

test('with no sessions at all, the message is shown and the load is timestamped', async (t) => {
    const page = setup(t);
    page.evenings = [];

    await onContentLoaded();

    assert.equal(page.viewModel.showNoNextSession(), true);
    assert.deepEqual(page.viewModel.currentSessions(), []);
    assert.equal(page.viewModel.nextSession(), null);
    assert.match(page.timestamp.textContent, /^Loaded: /);
});

test('the message is shown beside a running session that has nothing after it', async (t) => {
    const page = setup(t);

    await onContentLoaded();

    assert.equal(page.viewModel.showNoNextSession(), true);
    assert.equal(page.viewModel.currentSessions()[0]?.title(), 'Knots');
});

test('the message is not shown when the running session has one after it', async (t) => {
    const page = setup(t);
    page.evenings = [session, nextTerm];

    await onContentLoaded();

    assert.equal(page.viewModel.showNoNextSession(), false);
});

test('the message is not shown when there is only a next session', async (t) => {
    const page = setup(t);
    page.evenings = [nextTerm];

    await onContentLoaded();

    assert.equal(page.viewModel.showNoNextSession(), false);
});

test('the message is not shown when the first load fails', async (t) => {
    const page = setup(t);
    page.failing['/api/evenings'] = 'http';

    await onContentLoaded();

    assert.equal(page.viewModel.showNoNextSession(), false);
});

test('the message is not shown while the first load is running', async (t) => {
    const page = setup(t);
    page.evenings = [];

    const loading = onContentLoaded();

    assert.equal(page.viewModel.showNoNextSession(), false);
    await loading;
});

test('the message goes away when a refresh finds a next session', async (t) => {
    const page = setup(t);
    page.evenings = [];
    await onContentLoaded();
    assert.equal(page.viewModel.showNoNextSession(), true);

    page.evenings = [nextTerm];
    await refresh(t);

    assert.equal(page.viewModel.showNoNextSession(), false);
    assert.equal(page.viewModel.nextSession()?.title(), 'Next term');
});

test('the message stays when a later refresh fails', async (t) => {
    const page = setup(t);
    page.evenings = [];
    await onContentLoaded();

    page.failing['/api/evenings'] = 'http';
    await refresh(t);

    assert.equal(page.viewModel.showNoNextSession(), true);
});

test('a section without a name still loads the board', async (t) => {
    const page = setup(t);
    delete page.section.sectionName;

    await onContentLoaded();

    assertLoaded(page);
    assert.equal(page.viewModel.currentSection().sectionName(), '');
    assert.equal(page.viewModel.dataWarning(), null);
});

const EVENINGS = '/api/evenings';
const SECTION = '/api/sections/7';
const EVENTS = '/api/sections/7/terms/3/events';

// Built from local parts, so the expected text is the same in any time zone
const savedAt = (day, hour, minute) => new Date(2026, 0, day, hour, minute).toISOString();

const correctAsOf = (time) => "The noticeboard can't get updates from Online Scout Manager at the moment. "
    + `This information was correct as of ${time}.`;
const noProgramme = "The noticeboard can't get the programme from Online Scout Manager at the moment. "
    + 'It will try again at 19:15.';

test('there is no warning after a fresh load', async (t) => {
    const page = setup(t);

    await onContentLoaded();

    assert.equal(page.viewModel.dataWarning(), null);
});

test('saved evenings are shown with the time they were correct', async (t) => {
    const page = setup(t);
    page.staleSince[EVENINGS] = savedAt(13, 18, 45);

    await onContentLoaded();

    assert.equal(page.viewModel.dataWarning(), correctAsOf('18:45 on Tuesday 13 January 2026'));
    assertLoaded(page);
});

for (const oldestPath of [EVENINGS, SECTION, EVENTS]) {
    test(`the warning gives the oldest time when it is on ${oldestPath}`, async (t) => {
        const page = setup(t);
        for (const path of [EVENINGS, SECTION, EVENTS]) {
            page.staleSince[path] = savedAt(13, 18, 45);
        }
        page.staleSince[oldestPath] = savedAt(12, 9, 5);

        await onContentLoaded();

        assert.equal(page.viewModel.dataWarning(), correctAsOf('09:05 on Monday 12 January 2026'));
    });
}

test('saved events alone are enough to show the warning', async (t) => {
    const page = setup(t);
    page.staleSince[EVENTS] = savedAt(13, 18, 45);

    await onContentLoaded();

    assert.equal(page.viewModel.dataWarning(), correctAsOf('18:45 on Tuesday 13 January 2026'));
});

test('a failed first load says when it will try again', async (t) => {
    const page = setup(t);
    page.failing[EVENINGS] = 'http';

    await onContentLoaded();

    assert.equal(page.viewModel.dataWarning(), noProgramme);
});

test('a failed refresh keeps the data and says when it was correct', async (t) => {
    const page = setup(t);
    await onContentLoaded();

    page.failing[EVENINGS] = 'http';
    await refresh(t);

    assert.equal(page.viewModel.dataWarning(), correctAsOf('19:10 on Wednesday 14 January 2026'));
    assert.equal(page.viewModel.currentSessions()[0]?.title(), 'Knots');
});

test('a failed refresh after a stale load keeps the original time', async (t) => {
    const page = setup(t);
    page.staleSince[EVENINGS] = savedAt(13, 18, 45);
    await onContentLoaded();

    page.failing[EVENINGS] = 'http';
    await refresh(t);

    assert.equal(page.viewModel.dataWarning(), correctAsOf('18:45 on Tuesday 13 January 2026'));
});

test('saved data with no sessions left is not called correct', async (t) => {
    const page = setup(t);
    page.evenings = [];
    page.staleSince[EVENINGS] = savedAt(13, 18, 45);

    await onContentLoaded();

    assert.equal(page.viewModel.dataWarning(), noProgramme);
    assert.equal(page.viewModel.showNoNextSession(), false);
});

test('the warning goes away when fresh data follows a stale load', async (t) => {
    const page = setup(t);
    page.staleSince[EVENINGS] = savedAt(13, 18, 45);
    await onContentLoaded();

    page.staleSince = {};
    await refresh(t);

    assert.equal(page.viewModel.dataWarning(), null);
});

test('the warning goes away when fresh data follows a failed load', async (t) => {
    const page = setup(t);
    page.failing[EVENINGS] = 'http';
    await onContentLoaded();

    page.failing = {};
    await refresh(t);

    assert.equal(page.viewModel.dataWarning(), null);
});

const otherSession = sessionBetween('Pioneering', '2026-01-14T19:00:00', '2026-01-14T20:30:00',
    { id: 3, sectionId: '8', termId: 5 });
const cubsNext = sessionBetween('Cooking', '2026-01-21T18:30:00', '2026-01-21T20:00:00', { id: 4 });

const event = (name, date, extra = {}) =>
    ({ name, date, enddate: date, starttime: '10:00:00', endtime: '12:00:00', ...extra });

async function loadTwo(t, setupPage = () => {}) {
    const page = setup(t);
    page.evenings = [session, otherSession, cubsNext];
    setupPage(page);
    await onContentLoaded();
    return page;
}

const cardsOf = (page) => page.viewModel.currentSessions();

test('two sessions at once are both shown, each with its section', async (t) => {
    const page = await loadTwo(t);

    assert.deepEqual(cardsOf(page).map((card) => card.title()), ['Knots', 'Pioneering']);
    assert.deepEqual(cardsOf(page).map((card) => card.section().sectionName()), ['Cubs', 'Scouts']);
    assert.equal(cardsOf(page)[1].section().sectionLogo(), '/images/sections/scouts.png');
});

test('a section name that repeats its type is not shown beside the logo', async (t) => {
    const page = await loadTwo(t, (page) => {
        page.section.sectionName = 'CUBS';
    });

    assert.equal(cardsOf(page)[0].section().nameBesideLogo(), '');
});

test('a section name of its own is shown beside the logo', async (t) => {
    const page = await loadTwo(t, (page) => {
        page.section.sectionName = 'PANTHER PACK';
    });

    assert.equal(cardsOf(page)[0].section().nameBesideLogo(), 'Panther Pack');
});

test('with two sessions, the header has the group name and Scouts logo only', async (t) => {
    const page = await loadTwo(t);

    const header = page.viewModel.currentSection();
    assert.equal(header.groupName(), '1st Test');
    assert.equal(header.sectionName(), '');
    assert.equal(header.sectionLogo(), '/images/scouts-logo.png');
});

test('with two sessions, there is no next card or message about a new programme', async (t) => {
    const page = await loadTwo(t);

    assert.equal(page.viewModel.nextSession(), null);
    assert.equal(page.viewModel.showNoNextSession(), false);
});

test('each of two sessions says when its section meets next', async (t) => {
    const page = await loadTwo(t);

    assert.deepEqual(cardsOf(page).map((card) => card.nextTime()),
        ['21/01/2026 18:30 - Cooking', 'New programme coming soon']);
});

test('a next session without times is given by date alone', async (t) => {
    const page = await loadTwo(t, (page) => {
        page.evenings = [session, otherSession,
            { ...cubsNext, startDateTime: '2026-01-21T00:00:00', endDateTime: '2026-01-21T00:00:00' }];
    });

    assert.equal(cardsOf(page)[0].nextTime(), '21/01/2026 - Cooking');
});

test('stale data does not claim that a new programme is coming', async (t) => {
    const page = await loadTwo(t, (page) => {
        page.staleSince['/api/sections/8'] = savedAt(13, 18, 45);
    });

    assert.deepEqual(cardsOf(page).map((card) => card.nextTime()), ['21/01/2026 18:30 - Cooking', null]);
});

test('the warning gives the oldest time when it is on the second section\'s events', async (t) => {
    const page = await loadTwo(t, (page) => {
        page.staleSince['/api/evenings'] = savedAt(13, 18, 45);
        page.staleSince['/api/sections/8/terms/5/events'] = savedAt(12, 9, 5);
    });

    assert.equal(page.viewModel.dataWarning(), correctAsOf('09:05 on Monday 12 January 2026'));
});

test('both sections\' events are merged', async (t) => {
    const page = await loadTwo(t, (page) => {
        page.events.push(event('Camp', '01/03/2026'), event('Gala', '01/02/2026'));
        page.otherEvents.push(event('Hike', '15/02/2026'), event('Gala', '01/02/2026'));
    });

    assert.deepEqual(page.viewModel.upcomingEvents().eventList().map((item) => item.title()),
        ['Gala', 'Hike', 'Camp']);
});

test('an event without times does not stop the board loading', async (t) => {
    const page = setup(t);
    page.events.push(event('Camp', '01/03/2026', { starttime: null, endtime: null }));

    await onContentLoaded();

    assertLoaded(page);
    assert.equal(page.viewModel.upcomingEvents().eventList()[0].when(), '01/03/2026');
});

// The page is loaded on 14 January 2026 at 19:10
for (const [description, search, expected] of [
    ['no time', '', null],
    ['an invalid time', '?now=rubbish', null],
    ['a time to come', '?now=2027-01-12T18:31', 'Showing the board as it will be at 18:31 on Tuesday 12 January 2027.'],
    ['a time gone by', '?now=2026-01-13T18:31', 'Showing the board as it was at 18:31 on Tuesday 13 January 2026.']
]) {
    test(`with ${description} in the page address, the preview bar is right`, async (t) => {
        const page = setup(t);
        window.location.search = search;
        t.after(() => { window.location.search = ''; });

        await onContentLoaded();

        assert.equal(page.viewModel.previewTime(), expected);
    });
}
