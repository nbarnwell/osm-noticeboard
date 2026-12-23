import { DateTime } from 'luxon';

const MAX_EVENTS = 5;

const parseDate = (date) => DateTime.fromFormat(date ?? '', 'dd/MM/yyyy');

// The day at the given time, or null if there is no readable time
function atTime(day, time) {
    const parsed = DateTime.fromFormat(time ?? '', 'HH:mm:ss');
    return parsed.isValid ? day.set({ hour: parsed.hour, minute: parsed.minute, second: parsed.second }) : null;
}

// When the event starts and ends. Whatever OSM leaves out is taken to cover the whole day.
function eventPeriod(event) {
    const startDay = parseDate(event.date);
    const givenEndDay = parseDate(event.enddate);
    const endDay = givenEndDay.isValid && givenEndDay >= startDay ? givenEndDay : startDay;

    const start = atTime(startDay, event.starttime) ?? startDay;
    // An end time of 00:00 means it hasn't been set
    const givenEnd = event.endtime === '00:00:00' ? null : atTime(endDay, event.endtime);
    const end = givenEnd && givenEnd > start ? givenEnd : endDay.endOf('day');

    return { startDay, start, end };
}

// The soonest events that haven't ended by `now` and start within six months of the term starting,
// soonest first, each marked with whether it is under way
export function selectUpcomingEvents(events, termStartDate, now) {
    const to = DateTime.fromISO(termStartDate).plus({ months: 6 });

    return events
        .map(event => ({ event, ...eventPeriod(event) }))
        .filter(({ startDay, end }) => startDay <= to && end >= now)
        .sort((a, b) => a.startDay - b.startDay)
        .slice(0, MAX_EVENTS)
        .map(({ event, start }) => ({ ...event, ongoing: start <= now }));
}
