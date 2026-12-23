import { boardAddress } from './boardLink.js';

const { DateTime } = luxon;

const NOTES = { none: 'No session', outsideTerm: 'Not in term' };

const format = (date, pattern) => date.toFormat(pattern, { locale: 'en-GB' });

const { searchParams } = new URL(window.location.href);
const now = searchParams.get('now');

async function getSummary() {
  const url = new URL('api/session-summary', window.location.href);

  for (const name of ['now', 'term']) {
    if (searchParams.get(name)) {
      url.searchParams.set(name, searchParams.get(name));
    }
  }

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${await response.text().catch(() => response.statusText)}`);
  }

  return { summary: await response.json(), staleSince: response.headers.get('OSM-Data-As-Of') };
}

function describeSession(session) {
  const { date, title, startTime, endTime, onNow, warnings } = session;
  // A missing time is left out, as its warning already says so
  const times = startTime || endTime ? `, ${startTime ?? '?'} to ${endTime ?? '?'}` : '';
  return {
    when: `${format(DateTime.fromISO(date), 'ccc d LLL')}${times}`,
    // The title is the link to the board, so there has to be something to show
    title: title || 'Untitled session',
    href: boardAddress(session),
    onNow,
    warnings
  };
}

function describeTerm({ name, start, end }) {
  const from = DateTime.fromISO(start);
  const to = DateTime.fromISO(end);

  return `${name}: ${format(from, from.year === to.year ? 'd MMMM' : 'd MMMM yyyy')} to ${format(to, 'd MMMM yyyy')}`;
}

// Keeps the time being tested with
function termAddress(start) {
  const params = new URLSearchParams({ term: start });
  if (now) {
    params.set('now', now);
  }

  return `sessions.html?${params}`;
}

// Null when there is no other term to go to
function toLinks({ previous, next }) {
  if (!previous && !next) {
    return null;
  }

  return {
    previous: previous && { name: previous.name, href: termAddress(previous.start) },
    next: next && { name: next.name, href: termAddress(next.start) }
  };
}

const sectionLine = ({ name, typeName }) => typeName ? `${name} \u00B7 ${typeName}` : name;

function toWeek({ start, isThisWeek, sections }, sectionLines) {
  const date = format(DateTime.fromISO(start), 'd MMMM yyyy');

  return {
    heading: isThisWeek ? `This week: ${date}` : `Week of ${date}`,
    boxes: sections.map(({ sectionId, status, sessions }) => ({
      section: sectionLines.get(sectionId),
      status,
      note: NOTES[status] ?? null,
      sessions: sessions.map(describeSession)
    }))
  };
}

const viewModel = {
  state: ko.observable('loading'),
  staleWarning: ko.observable(null),
  term: ko.observable(null),
  links: ko.observable(null),
  weeks: ko.observableArray([])
};

ko.applyBindings(viewModel);

try {
  const { summary, staleSince } = await getSummary();
  const sectionLines = new Map(summary.sections.map(section => [section.id, sectionLine(section)]));

  if (staleSince) {
    viewModel.staleWarning("Couldn't get updates from Online Scout Manager. "
      + `This information was correct as of ${format(DateTime.fromISO(staleSince), "HH:mm 'on' cccc d MMMM yyyy")}.`);
  }

  viewModel.term(summary.term && describeTerm(summary.term));
  viewModel.links(toLinks(summary));
  viewModel.weeks(summary.weeks.map(week => toWeek(week, sectionLines)));
  viewModel.state('loaded');
} catch (error) {
  console.error('[Session summary] Error loading sessions:', error);
  viewModel.state('failed');
}
