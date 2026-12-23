/**
 * View model for a scout section
 */
export default class SectionViewModel {
    /**
     * Create a new section view model
     * @param {string} groupName - Name of the scout group
     * @param {string} sectionName - Name of the section
     * @param {string} sectionType - Type of section (Beavers, Cubs, etc.)
     * @param {string} sectionLogo - Path to the section logo image
     */
    constructor(groupName, sectionName, sectionType, sectionLogo) {
        this.groupName = ko.observable(groupName);
        this.sectionName = ko.observable(sectionName);
        this.sectionType = ko.observable(sectionType);
        this.sectionLogo = ko.observable(sectionLogo);
        // The logo already shows the section type, so a name that only repeats it isn't needed
        this.nameBesideLogo = ko.computed(() => {
            const name = this.sectionName() ?? '';
            const type = this.sectionType() ?? '';
            return name.trim().toLowerCase() === type.trim().toLowerCase() ? '' : name;
        });
    }
}