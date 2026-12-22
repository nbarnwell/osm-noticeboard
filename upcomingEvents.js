import { DateTime } from 'luxon';

const MAX_EVENTS = 5;

const parseEventDate = (event) => DateTime.fromFormat(event.date, 'dd/MM/yyyy');

// The soonest events from today up to six months after the term starts, soonest first
export function selectUpcomingEvents(events, termStartDate, now = DateTime.now()) {
    const today = now.startOf('day');
    const to = DateTime.fromISO(termStartDate).plus({ months: 6 });

    return events
        .map(event => ({ event, date: parseEventDate(event) }))
        .filter(({ date }) => date >= today && date <= to)
        .sort((a, b) => a.date - b.date)
        .slice(0, MAX_EVENTS)
        .map(({ event }) => event);
}
