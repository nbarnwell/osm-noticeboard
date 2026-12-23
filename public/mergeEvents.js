const MAX_EVENTS = 5;

// dd/MM/yyyy to yyyy-MM-dd, which sorts in date order
const sortableDate = (event) => event.date.split('/').reverse().join('-');

// A joint event can have its own copy, with its own ID, in each section
const identity = (event) => JSON.stringify([event.name, event.date, event.starttime]);

/**
 * Combine the event lists of several sections into the soonest five
 */
export default function mergeEvents(lists) {
  const events = lists.flatMap(list => list ?? []);
  const unique = new Map(events.map(event => [identity(event), event]));

  return [...unique.values()]
    .sort((a, b) => sortableDate(a).localeCompare(sortableDate(b)))
    .slice(0, MAX_EVENTS);
}
