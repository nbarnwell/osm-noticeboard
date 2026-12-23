import EventListViewModel from './EventListViewModel.js';

/**
 * Main view model for the index page
 */
export default class IndexViewModel {
    /**
     * Create a new index view model
     */
    constructor() {
        this.currentSection = ko.observable();
        this.currentSessions = ko.observable([]);
        this.showingTwo = ko.computed(() => this.currentSessions().length > 1);
        this.nextSession = ko.observable();
        this.upcomingEvents = ko.observable();
        // Stays false until a load succeeds, so the message can't show while loading or after a failure
        this.showNoNextSession = ko.observable(false);
        // The text of the bar saying which time the board is showing, or null when it's the current time
        this.previewTime = ko.observable(null);
        // The text of the warning bar, or null when there is nothing to warn about
        this.dataWarning = ko.observable(null);
        // When the information on the board was correct, or null when it has none
        this.dataAsOf = null;
    }

    /**
     * Set the current section
     * @param {SectionViewModel} section - Section view model
     */
    setCurrentSection(section) {
        this.currentSection(section);
    }

    /**
     * Set the current sessions
     * @param {SessionViewModel[]} sessions - Session view models, at most two
     */
    setCurrentSessions(sessions) {
        this.currentSessions(sessions);
    }

    /**
     * Set the next session
     * @param {SessionViewModel} session - Session view model
     */
    setNextSession(session) {
        this.nextSession(session);
    }

    /**
     * Set whether to say that there is no next session yet
     * @param {boolean} show - True to show the message
     */
    setShowNoNextSession(show) {
        this.showNoNextSession(show);
    }

    /**
     * Set the upcoming events
     * @param {EventListViewModel} events - Events list view model
     */
    setUpcomingEvents(events) {
        this.upcomingEvents(events);
    }

    /**
     * Set the text of the bar saying which time the board is showing
     * @param {string|null} text - The text, or null to hide the bar
     */
    setPreviewTime(text) {
        this.previewTime(text);
    }

    /**
     * Set the text of the warning bar
     * @param {string|null} text - The warning, or null to hide the bar
     */
    setDataWarning(text) {
        this.dataWarning(text);
    }

    /**
     * Set when the information on the board was correct
     * @param {DateTime|null} time - The time, or null when the board has no information
     */
    setDataAsOf(time) {
        this.dataAsOf = time;
    }
}
