const { DateTime } = luxon;

/**
 * The address of the board showing a session, given as the session summary API gives it.
 * The board shows what is on at a time, so this picks one that puts the session on it.
 */
export function boardAddress({ date, startTime, endTime }) {
  return `./?now=${timeToShow(date, startTime, endTime).toFormat("yyyy-MM-dd'T'HH:mm")}`;
}

function timeToShow(date, startTime, endTime) {
  // Without a time, the board counts a session as on all day
  if (!startTime) {
    return DateTime.fromISO(`${date}T12:00`);
  }

  const start = DateTime.fromISO(`${date}T${startTime}`);

  if (!endTime || endTime === startTime) {
    return start;
  }

  // A minute after the start, so that a session ending as this one starts has gone.
  // The board never counts one that finishes before it starts as on, so for that it's a minute
  // before, to show it as next.
  return start.plus({ minutes: endTime > startTime ? 1 : -1 });
}
