import { DateTime } from 'luxon';

export const termStart = (term) => DateTime.fromISO(term.startDate);
export const termEnd = (term) => DateTime.fromISO(term.endDate).endOf('day');

export const isMidnight = (time) => time.hour === 0 && time.minute === 0;
const isUntimed = (evening) => isMidnight(evening.startDateTime) || isMidnight(evening.endDateTime);

// Evenings without a set time go last, as they do on the board
const byTimedThenSoonest = (a, b) =>
    (isUntimed(a) - isUntimed(b)) || (a.startDateTime - b.startDateTime);

// Every evening in the current terms. A section with none left to come also gets its next
// evening from a later term.
export async function getEvenings(queries, now) {
    const termsBySection = Map.groupBy(await queries.getTerms(), term => term.sectionId);

    const evenings = await Promise.all(
        [...termsBySection.values()].map(terms => getSectionEvenings(queries, terms, now)));

    return evenings.flat();
}

async function getSectionEvenings(queries, terms, now) {
    const currentTerms = terms.filter(term => termStart(term) <= now && termEnd(term) >= now);

    const evenings = (await Promise.all(currentTerms.map(async term => {
        const termEvenings = await getTermEvenings(queries, term);
        return Promise.all(termEvenings.map(evening => addBadgeLinks(queries, evening)));
    }))).flat();

    if (evenings.some(evening => evening.startDateTime > now)) {
        return evenings;
    }

    const next = await findNextEvening(queries, terms, now);
    return next ? [...evenings, await addBadgeLinks(queries, next)] : evenings;
}

// One term at a time, stopping at the first with an evening, to limit requests to OSM
async function findNextEvening(queries, terms, now) {
    const laterTerms = terms
        .filter(term => termStart(term) > now)
        .sort((a, b) => termStart(a) - termStart(b));

    for (const term of laterTerms) {
        const upcoming = (await getTermEvenings(queries, term))
            .filter(evening => evening.startDateTime > now)
            .sort(byTimedThenSoonest);

        if (upcoming.length > 0) {
            return upcoming[0];
        }
    }

    return null;
}

// A time left empty in OSM means the same as 00:00: it hasn't been set
const meetingTime = (date, time) => DateTime.fromISO(date + 'T' + (time || '00:00:00'));

export async function getTermEvenings(queries, term) {
    const programme = await queries.getProgramme(term.sectionId, term.id);

    if (!Array.isArray(programme?.items)) {
        return [];
    }

    return programme.items.map(evening => ({
        id: evening.eveningid,
        sectionId: evening.sectionid,
        termId: term.id,
        title: evening.title,
        startDateTime: meetingTime(evening.meetingdate, evening.starttime),
        endDateTime: meetingTime(evening.meetingdate, evening.endtime),
        location: evening.location?.trim() || null,
        notesForParents: evening.notesforparents,
        parentsRequired: parseInt(evening.parentsrequired)
    }));
}

async function addBadgeLinks(queries, evening) {
    const detail = await queries.getProgrammeDetail(evening.sectionId, evening.termId, evening.id);
    return { ...evening, badgeLinks: detail.items[0].badgelinks };
}
