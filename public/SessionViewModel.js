/**
 * View model for a scout session
 */
export default class SessionViewModel {
    /**
     * Create a new session view model
     * @param {object} session
     * @param {string|number} session.id - Session ID
     * @param {string} session.title - Session title
     * @param {string} session.date - Session date
     * @param {string} session.startTime - Start time
     * @param {string} session.endTime - End time
     * @param {string} session.notesForParents - Notes for parents
     * @param {number} session.parentsRequired - Number of parents required
     * @param {string|null} session.location - Where it is, or null when it's at the hut
     * @param {boolean} session.hasTime - False when its times haven't been set in OSM
     * @param {SectionViewModel|null} [session.section] - Its section, when the card has to name it
     * @param {string|null} [session.nextTime] - Its section's next session, when the card has to show it
     */
    constructor({ id, title, date, startTime, endTime, notesForParents, parentsRequired,
                  location, hasTime, section = null, nextTime = null }) {
        this.id = ko.observable(id);
        this.title = ko.observable(title);
        this.date = ko.observable(date);
        this.startTime = ko.observable(startTime);
        this.endTime = ko.observable(endTime);
        this.notesForParents = ko.observable(notesForParents);
        this.parentsRequired = ko.observable(parentsRequired);
        this.location = ko.observable(location);
        this.hasTime = ko.observable(hasTime);
        this.section = ko.observable(section);
        this.nextTime = ko.observable(nextTime);
        this.badges = ko.observableArray([]);

            // Computed observable for visibility
            this.showParentsRequired = ko.computed(() => this.parentsRequired() > 0);
    }

    /**
     * Add a badge to the session if not already present
     * @param {BadgeViewModel} badgeViewModel - Badge to add
     */
    addBadge(badgeViewModel) {
        if (!this.badges().map(b => b.badgeName()).includes(badgeViewModel.badgeName())) {
            this.badges.push(badgeViewModel);
        }
    }
}