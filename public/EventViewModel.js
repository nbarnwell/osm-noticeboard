/**
 * View model for a single event
 */
export default class EventViewModel {
    /**
     * Create a new event view model
     * @param {object} event
     * @param {string} event.title - Event title
     * @param {string} event.date - Start date
     * @param {string|null} event.endDate - End date
     * @param {string|null} event.startTime - Start time
     * @param {string|null} event.endTime - End time
     * @param {string} event.location - Event location
     * @param {string} event.cost - Event cost
     * @param {boolean} event.ongoing - Whether it is under way
     */
    constructor({ title, date, endDate, startTime, endTime, location, cost, ongoing }) {
        this.title = ko.observable(title);
        this.date = ko.observable(date);
        this.endDate = ko.observable(endDate);
        this.startTime = ko.observable(startTime);
        this.endTime = ko.observable(endTime);
        this.ongoing = ko.observable(ongoing);

        // OSM leaves out any of the end date and the times
        this.when = ko.computed(() => {
            const shortTime = (time) => time?.substring(0, 5);
            const join = (parts, separator) => parts.filter(Boolean).join(separator);
            const lastDay = this.endDate() !== this.date() ? this.endDate() : null;

            return join([
                join([this.date(), shortTime(this.startTime())], ' '),
                join([lastDay, shortTime(this.endTime())], ' ')
            ], ' - ');
        });

        this.location = ko.observable(location);
        this.cost = ko.observable(cost);
        
        // Computed observable to format cost as currency
        this.formattedCost = ko.computed(() => {
            const costValue = this.cost();
            if (costValue === null || costValue === undefined || costValue === '') {
                return '';
            }
            
            // Convert to number and format as currency
            const numericCost = parseFloat(costValue);
            if (isNaN(numericCost)) {
                return costValue; // Return original if not a number
            }
            
            return `£${numericCost.toFixed(2)}`;
        });
    }
}