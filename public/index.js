import EventListViewModel from './EventListViewModel.js';
import EventViewModel from './EventViewModel.js';
import BadgeViewModel from './BadgeViewModel.js';
import IndexViewModel from './IndexViewModel.js';
import SectionViewModel from './SectionViewModel.js';
import SessionViewModel from './SessionViewModel.js';
import toTitleCase from './Text.js';
import { isUntimed, selectSessions } from './sessionSelection.js';
import mergeEvents from './mergeEvents.js';

const { DateTime } = luxon;

async function get(path, params = {}) {
  const url = new URL(path, window.location.origin);

  // Add query params if provided
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, value);
    }
  });

  const response = await fetch(url, { method: 'GET' });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`HTTP ${response.status}: ${errorText || response.statusText}`);
  }

  return { data: await response.json(), staleSince: response.headers.get('OSM-Data-As-Of') };
}

// Format time in "HH:mm" 24-hour format
function formatTime(dateString) {
  return DateTime.fromISO(dateString)
    .toFormat('HH:mm');
}

// Format date in "DD/MM/YYYY" format
function formatDate(dateString) {
  return DateTime.fromISO(dateString)
    .toFormat('dd/MM/yyyy');
}

function nextQuarterHour(now) {
  return now.plus({ minutes: 15 - (now.minute % 15) }).startOf('minute');
}

// The server sends UTC ISO strings, which sort in date order
function oldest(times) {
  return times.filter(time => time !== null).sort()[0] ?? null;
}

/**
 * The text for the warning bar when the board can't get up-to-date information
 * @param {DateTime|null} dataAsOf - When the information shown was correct, or null if there is none
 */
function describeDataProblem(dataAsOf) {
  if (dataAsOf === null) {
    return "The noticeboard can't get the programme from Online Scout Manager at the moment. "
      + `It will try again at ${nextQuarterHour(DateTime.now()).toFormat('HH:mm')}.`;
  }

  return "The noticeboard can't get updates from Online Scout Manager at the moment. "
    + `This information was correct as of ${dataAsOf.toFormat("HH:mm 'on' cccc d MMMM yyyy", { locale: 'en-GB' })}.`;
}

/**
 * The text of the bar shown when the page address gives the time, or null when it doesn't
 */
function describePreview(nowParam) {
  const time = nowParam ? DateTime.fromISO(nowParam) : null;

  if (!time?.isValid) {
    return null;
  }

  const verb = time < DateTime.now() ? 'was' : 'will be';
  return `Showing the board as it ${verb} at ${time.toFormat("HH:mm 'on' cccc d MMMM yyyy", { locale: 'en-GB' })}.`;
}

/**
 * Set the page load timestamp in the bottom-right corner
 */
function setPageLoadTimestamp() {
  const now = DateTime.now();
  const timestampElement = document.getElementById('page-timestamp');

  if (timestampElement) {
    // Format as "DD/MM/YYYY HH:mm:ss"
    const formattedDateTime = now.toFormat('dd/MM/yyyy HH:mm:ss');

    timestampElement.textContent = `Loaded: ${formattedDateTime}`;
    timestampElement.style.cursor = 'pointer';
    timestampElement.title = 'Click to reload data';
  }
}

/**
 * Start ticking clock in the bottom left
 */
function startClock() {
  const clockElement = document.getElementById('page-clock');

  function updateClock() {
    const now = DateTime.now();
    // Format as "DD/MM/YYYY HH:mm:ss"
    const formattedDateTime = now.toFormat('dd/MM/yyyy HH:mm:ss');

    if (clockElement) {
      clockElement.textContent = formattedDateTime;
    }
  }

  updateClock();             // show immediately
  setInterval(updateClock, 1000); // update every second
}

function logoUrl(sectionType) {
  return `/images/sections/${sectionType}.png`;
}

/**
 * Pick a random background image (custom dir when configured, else shipped defaults)
 */
async function applyRandomBackground() {
  try {
    const { url } = (await get('api/background')).data;
    if (url) {
      document.body.style.backgroundImage = `url('${url}')`;
    }
  } catch (error) {
    console.error('[Noticeboard] Failed to load background image:', error);
  }
}

function getBadgeFilename(badge) {
  if (!badge || typeof badge.picture !== "string") return null;
  return badge.picture.split('/').pop();
}

/**
 * Fetch evenings and determine current/next sessions
 */
async function fetchSessions(now) {
  const { data: evenings, staleSince } = await get('api/evenings', { now: now.toISO() });
  return { ...selectSessions(evenings, now), staleSince };
}

function toSessionViewModel(session, extras = {}) {
  const viewModel = new SessionViewModel({
    id: session.id,
    title: session.title,
    date: formatDate(session.startDateTime),
    startTime: formatTime(session.startDateTime),
    endTime: formatTime(session.endDateTime),
    notesForParents: session.notesForParents,
    parentsRequired: session.parentsRequired,
    location: session.location,
    hasTime: !isUntimed(session),
    ...extras
  });

  for (const badge of session.badgeLinks) {
    viewModel.addBadge(new BadgeViewModel(badge.sectionLongName, badge.badgetypeLongName, badge.badgeLongName, getBadgeFilename(badge)));
  }

  return viewModel;
}

// One line for a session card. Null hides it.
function describeNextTime(next, staleSince) {
  if (next === null) {
    // Out-of-date data can't show that a new programme is on its way
    return staleSince === null ? 'New programme coming soon' : null;
  }

  const time = isUntimed(next) ? '' : ` ${formatTime(next.startDateTime)}`;
  return `${formatDate(next.startDateTime)}${time} - ${next.title}`;
}

// The section of a session and its events, for that session's term
async function loadSection({ sectionId, termId }, now) {
  const { data: section, staleSince: sectionStaleSince } = await get(`api/sections/${sectionId}`);
  const { data: events, staleSince: eventsStaleSince } = await get(`api/sections/${section.id}/terms/${termId}/events`, { now: now.toISO() });

  // Keyed by the session's ID for the section: OSM gives that as text, and the section's as a number
  return { sectionId, section, events, staleTimes: [sectionStaleSince, eventsStaleSince] };
}

function toSectionViewModel(section) {
  return new SectionViewModel(toTitleCase(section.groupName), toTitleCase(section.sectionName), toTitleCase(section.sectionType), logoUrl(section.sectionType));
}

/**
 * Load session data and populate the view model
 */
async function loadSessionData(viewModel, { current, next, staleSince: sessionsStaleSince }, now) {
  const showingTwo = current.length > 1;

  // The sessions that decide which sections the board is about
  const featured = current.length > 0 ? current.map(({ session }) => session) : next ? [next] : [];
  const sessionBySection = new Map(featured.map(session => [session.sectionId, session]));
  const loaded = await Promise.all([...sessionBySection.values()].map(session => loadSection(session, now)));
  const sectionById = new Map(loaded.map(({ sectionId, section }) => [sectionId, section]));
  const staleTimes = [sessionsStaleSince, ...loaded.flatMap(result => result.staleTimes)];

  // Build new view models first (to avoid flickering)
  let sectionViewModel = null;
  if (showingTwo) {
    const groupName = toTitleCase(sectionById.get(featured[0].sectionId).groupName);
    sectionViewModel = new SectionViewModel(groupName, '', 'Scouts', '/images/scouts-logo.png');
  } else if (loaded.length > 0) {
    sectionViewModel = toSectionViewModel(loaded[0].section);
  }

  const currentSessionViewModels = current.map(({ session, next: sectionNext }) => toSessionViewModel(session, showingTwo
    ? {
      section: toSectionViewModel(sectionById.get(session.sectionId)),
      nextTime: describeNextTime(sectionNext, oldest(staleTimes))
    }
    : {}));

  // With two sessions, each card gives its own next time instead
  const nextSessionViewModel = !showingTwo && next ? toSessionViewModel(next) : null;

  let eventlist = null;
  const events = mergeEvents(loaded.map(result => result.events));
  if (events.length > 0) {
    eventlist = new EventListViewModel();
    for (const evt of events) {
      eventlist.addEvent({
        title: evt.name,
        date: evt.date,
        endDate: evt.enddate,
        startTime: evt.starttime,
        endTime: evt.endtime,
        location: evt.location,
        cost: evt.cost,
        ongoing: evt.ongoing
      });
    }
  }

  const staleSince = oldest(staleTimes);
  const hasSession = featured.length > 0;

  // Saved data with no sessions left tells people nothing, so don't call it correct
  const dataAsOf = staleSince === null ? DateTime.now() : hasSession ? DateTime.fromISO(staleSince) : null;

  // Now update the view model all at once (reduces flickering)
  viewModel.setCurrentSessions(currentSessionViewModels);
  viewModel.setNextSession(nextSessionViewModel);
  // Out-of-date data can't show that a new programme is on its way
  viewModel.setShowNoNextSession(!showingTwo && nextSessionViewModel === null && staleSince === null);
  viewModel.setCurrentSection(sectionViewModel);
  viewModel.setUpcomingEvents(eventlist);
  viewModel.setDataAsOf(dataAsOf);
  viewModel.setDataWarning(staleSince === null ? null : describeDataProblem(dataAsOf));
}

document.addEventListener("DOMContentLoaded", async function () {
  const indexViewModel = new IndexViewModel();

  // None of this depends on the data, so a failed first load can't prevent it
  ko.applyBindings(indexViewModel);
  indexViewModel.setPreviewTime(describePreview(new URLSearchParams(window.location.search).get('now')));
  startClock();
  applyRandomBackground();

  // Add click handler to timestamp for manual refresh
  const timestampElement = document.getElementById('page-timestamp');
  if (timestampElement) {
    timestampElement.addEventListener('click', async () => {
      console.log('[Noticeboard] Manual reload triggered');
      await reloadData(indexViewModel);
    });
  }

  // Never rejects: errors are logged and the next refresh tries again
  await reloadData(indexViewModel);

  // Set up auto-refresh functionality
  setupAutoRefresh(indexViewModel);
});

/**
 * Auto-refresh functionality - reloads data without full page refresh
 * Updates on every quarter-hour (x:00, x:15, x:30, x:45)
 */
const AUTO_REFRESH_ENABLED = true; // Set to false in development

async function reloadData(viewModel) {
  try {
    console.log('[Noticeboard] Reloading data...');
    
    const urlParams = new URLSearchParams(window.location.search);
    const nowParam = urlParams.get('now');

    // Use the query parameter if present, otherwise use the current date
    const now = nowParam ? DateTime.fromISO(nowParam) : DateTime.now();
    const sessions = await fetchSessions(now);

    if (sessions.current.length === 0) {
      console.log(`No current session found matching timestamp ${now}`);
    } else {
      const titles = sessions.current.map(({ session }) => session.title).join(', ');
      console.log(`Current sessions found matching timestamp ${now}: ${titles}`);
    }

    // Load the session data into the view model
    await loadSessionData(viewModel, sessions, now);
    
    // Update the page load timestamp
    setPageLoadTimestamp();
    
    console.log('[Noticeboard] Data reloaded successfully');
  } catch (error) {
    console.error('[Noticeboard] Error reloading data:', error);
    viewModel.setDataWarning(describeDataProblem(viewModel.dataAsOf));
  }
}

function setupAutoRefresh(viewModel) {
  if (!AUTO_REFRESH_ENABLED) {
    console.log('[Noticeboard] Auto-refresh is disabled');
    return;
  }
  
  function scheduleNextRefresh() {
    const now = DateTime.now();

    const nextRefresh = nextQuarterHour(now);

    const timeUntilRefresh = nextRefresh.toMillis() - now.toMillis();

    console.log(
      `[Noticeboard] Next auto-refresh scheduled at ${nextRefresh.toFormat('HH:mm')} (${Math.round(
        timeUntilRefresh / 1000
      )}s)`
    );

    setTimeout(async () => {
      await reloadData(viewModel);
      scheduleNextRefresh(); // schedule the next refresh
    }, timeUntilRefresh);
  }

  scheduleNextRefresh();
}