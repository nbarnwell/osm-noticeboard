const { DateTime } = luxon;

// How long a session stays on the board after it ends, when no other is running
const GRACE_MINUTES = 15;
const MAX_CURRENT = 2;

const startOf = (session) => DateTime.fromISO(session.startDateTime ?? '');
const endOf = (session) => DateTime.fromISO(session.endDateTime ?? '');

const isUnset = (time) => !time.isValid || (time.hour === 0 && time.minute === 0);

/** Whether the session's start or end time hasn't been set in OSM */
export function isUntimed(session) {
  return isUnset(startOf(session)) || isUnset(endOf(session));
}

// Timed before untimed, then soonest
function byTimedThenSoonest(a, b) {
  return (isUntimed(a) - isUntimed(b)) || (startOf(a) - startOf(b)) || (a.id - b.id);
}

// A session without a location is at the hut, where the board is, so it goes first
function byHutFirst(a, b) {
  return (Boolean(a.location) - Boolean(b.location)) || byTimedThenSoonest(a, b);
}

function currentSessions(evenings, now) {
  const timed = evenings.filter(session => !isUntimed(session) && startOf(session) <= now);

  let running = timed.filter(session => endOf(session) >= now);
  if (running.length === 0) {
    running = timed.filter(session => endOf(session).plus({ minutes: GRACE_MINUTES }) >= now);
  }

  // There's no telling when these are on, so they count for the whole of their day
  const untimedToday = evenings.filter(session => isUntimed(session) && now.hasSame(startOf(session), 'day'));

  return [...running, ...untimedToday].sort(byHutFirst).slice(0, MAX_CURRENT);
}

/**
 * Choose what the board shows at `now`
 * @returns {{current: {session: object, next: object|null}[], next: object|null}}
 * Up to two current sessions, each with its section's next one, and the single session to show
 * as next, which is null when two are current
 */
export function selectSessions(evenings, now) {
  const sorted = [...evenings].sort(byTimedThenSoonest);
  const future = sorted.filter(session => startOf(session) > now);

  const current = currentSessions(sorted, now).map(session => ({
    session,
    next: future.find(candidate => candidate.sectionId === session.sectionId) ?? null
  }));

  const next = current.length === 0 ? future[0] ?? null
    : current.length === 1 ? current[0].next
    : null;

  return { current, next };
}
