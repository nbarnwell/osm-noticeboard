// The section with this ID, or null if there isn't one.
// The names are optional: without them the group name falls back to the one in the section's settings.
export async function getSection(queries, id) {
    const section = (await queries.getSections()).find(x => x.id === id);

    if (!section) {
        return null;
    }

    return withNames(section, await loadNames(queries));
}

// Every section, with its names
export async function getAllSections(queries) {
    const sections = await queries.getSections();
    const names = await loadNames(queries);

    return sections.map(section => withNames(section, names));
}

function withNames(section, allNames) {
    const names = allNames.find(x => x.id === section.id);

    return {
        ...section,
        groupName: names?.groupName || section.groupName,
        sectionName: names?.sectionName
    };
}

async function loadNames(queries) {
    try {
        return await queries.getSectionNames();
    } catch (error) {
        console.warn(`Showing sections without their names: ${error.message}`);
        return [];
    }
}
