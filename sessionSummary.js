import { DateTime } from 'luxon';
import { getTermEvenings, isMidnight, termEnd, termStart } from './evenings.js';
import { getAllSections } from './sections.js';

// In the order of Luxon's weekdays, starting with Monday
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Youngest first
const AGE_ORDER = ['earlyyears', 'beavers', 'cubs', 'scouts', 'explorers'];

// What each section has planned, week by week, in one term: the one starting on termStartDate,
// or else the current or next one.
// Only what the page shows is returned: it has no login, so locations and notes are left out.
export async function getSessionSummary(queries, now, termStartDate) {
    const terms = await queries.getTerms();
    const allSections = await getAllSections(queries);

    const sectionIds = new Set(allSections.map(section => section.id));
    const groups = groupTerms(terms.filter(term => sectionIds.has(term.sectionId)))
        .filter(group => group.end >= now.minus({ years: 1 }));

    if (groups.length === 0) {
        return { term: null, previous: null, next: null, sections: [], weeks: [] };
    }

    const index = chooseGroup(groups, now, termStartDate);
    const group = groups[index];
    const termsBySection = Map.groupBy(group.terms, term => term.sectionId);

    const sections = allSections
        .filter(section => termsBySection.has(section.id))
        .map(section => ({
            id: section.id,
            ...describeSection(section),
            type: section.sectionType,
            usualDay: toUsualDay(section.meetingDay),
            terms: termsBySection.get(section.id)
        }))
        .sort(byAgeThenName);

    const plans = await Promise.all(sections.map(async section => ({
        ...section,
        evenings: (await Promise.all(section.terms.map(term => getTermEvenings(queries, term)))).flat()
    })));

    const thisWeek = now.startOf('week').toISODate();
    const weeks = listWeeks(group)
        .map(start => ({
            start: start.toISODate(),
            isThisWeek: start.toISODate() === thisWeek,
            sections: plans.map(plan => summariseWeek(plan, start, now))
        }))
        // A term can start or end on a day when no section meets
        .filter(week => week.sections.some(section => section.status !== 'outsideTerm'));

    return {
        term: { ...toLink(group), end: group.end.toISODate() },
        previous: toLink(groups[index - 1]),
        next: toLink(groups[index + 1]),
        sections: plans.map(({ id, name, typeName }) => ({ id, name, typeName })),
        weeks
    };
}

// Each section has its own terms in OSM, and their dates and names can differ slightly, while names
// get reused from year to year. So terms go together when one starts before the other is half over.
function groupTerms(terms) {
    const groups = [];

    for (const term of terms.toSorted((a, b) => termStart(a) - termStart(b))) {
        const group = groups.at(-1);

        if (group && termStart(term) < group.midpoint) {
            group.terms.push(term);
            group.end = DateTime.max(group.end, termEnd(term));
        } else {
            const start = termStart(term);
            const end = termEnd(term);

            groups.push({
                name: term.name,
                start,
                end,
                midpoint: start.plus({ milliseconds: end.diff(start).toMillis() / 2 }),
                terms: [term]
            });
        }
    }

    return groups;
}

// An unknown start date, as from an old bookmark, gives the same term as none at all
function chooseGroup(groups, now, termStartDate) {
    const asked = groups.findIndex(group => group.start.toISODate() === termStartDate);

    if (asked !== -1) {
        return asked;
    }

    const current = groups.findIndex(group => group.end >= now);
    return current !== -1 ? current : groups.length - 1;
}

function toLink(group) {
    return group ? { name: group.name, start: group.start.toISODate() } : null;
}

function describeSection({ id, sectionName, sectionType }) {
    const type = toTypeName(sectionType);
    const name = sectionName || type || `Section ${id}`;
    const comparable = text => text?.trim().toLowerCase();

    // A type that only repeats the name isn't worth showing, the same rule as on the board
    return { name, typeName: comparable(type) === comparable(name) ? null : type };
}

function toTypeName(type) {
    if (!type) {
        return null;
    }

    // What the Scouts call their youngest section
    return type === 'earlyyears' ? 'Squirrels' : type[0].toUpperCase() + type.slice(1);
}

function toUsualDay(meetingDay) {
    return DAYS.find(day => day.toLowerCase() === meetingDay?.toLowerCase()) ?? null;
}

function byAgeThenName(a, b) {
    const age = ({ type }) => {
        const index = AGE_ORDER.indexOf(type);
        return index === -1 ? AGE_ORDER.length : index;
    };

    return (age(a) - age(b)) || a.name.localeCompare(b.name);
}

// The Monday of every week from the one in which the term starts to the one in which it ends
function listWeeks({ start, end }) {
    const weeks = [];

    for (let week = start.startOf('week'); week <= end; week = week.plus({ weeks: 1 })) {
        weeks.push(week);
    }

    return weeks;
}

function summariseWeek({ id, usualDay, terms, evenings }, start, now) {
    const end = start.endOf('week');
    const thisWeek = evenings
        .filter(evening => evening.startDateTime >= start && evening.startDateTime <= end)
        .sort((a, b) => a.startDateTime - b.startDateTime);

    // An extra activity on another day is fine when the usual meeting is there too, or when the
    // usual day is in a different term
    const missesUsualDay = usualDay !== null
        && isInTerm(terms, usualDay, start)
        && !thisWeek.some(evening => DAYS[evening.startDateTime.weekday - 1] === usualDay);

    return {
        sectionId: id,
        status: thisWeek.length > 0 ? 'planned'
            : isInTerm(terms, usualDay, start) ? 'none'
                : 'outsideTerm',
        sessions: thisWeek.map(evening => toSession(evening, missesUsualDay ? usualDay : null, now))
    };
}

// Whether the usual meeting day that week is in a term, or any day if the usual one isn't known
function isInTerm(terms, usualDay, weekStart) {
    const day = usualDay && weekStart.plus({ days: DAYS.indexOf(usualDay) });
    const from = day || weekStart;
    const to = day || weekStart.endOf('week');

    return terms.some(term => termStart(term) <= to && termEnd(term) >= from);
}

function toSession({ title, startDateTime, endDateTime }, missedDay, now) {
    const toTime = time => isMidnight(time) ? null : time.toFormat('HH:mm');

    return {
        date: startDateTime.toISODate(),
        title,
        startTime: toTime(startDateTime),
        endTime: toTime(endDateTime),
        onNow: isOnNow(startDateTime, endDateTime, now),
        warnings: [
            missedDay && `Not on the usual day (${missedDay})`,
            describeTimeProblem(startDateTime, endDateTime)
        ].filter(Boolean)
    };
}

// Never for a session with a missing or wrong time, because there's no telling when it's on
function isOnNow(start, end, now) {
    return describeTimeProblem(start, end) === null && start <= now && now <= end;
}

function describeTimeProblem(start, end) {
    if (isMidnight(start)) {
        return isMidnight(end) ? 'No start or finish time' : 'No start time';
    }

    if (isMidnight(end)) {
        return 'No finish time';
    }

    return end <= start ? 'Finishes at or before its start time' : null;
}
