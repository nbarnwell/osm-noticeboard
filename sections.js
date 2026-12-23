// The section with this ID, or null if there isn't one.
// The names are optional: without them the group name falls back to the one in the section's settings.
export async function getSection(queries, id) {
    const section = (await queries.getSections()).find(x => x.id === id);

    if (!section) {
        return null;
    }

    const names = await findNames(queries, id);
    return {
        ...section,
        groupName: names?.groupName || section.groupName,
        sectionName: names?.sectionName
    };
}

async function findNames(queries, id) {
    try {
        return (await queries.getSectionNames()).find(x => x.id === id);
    } catch (error) {
        console.warn(`Showing section ${id} without its name: ${error.message}`);
        return undefined;
    }
}
