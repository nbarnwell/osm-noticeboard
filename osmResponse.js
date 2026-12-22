// Sends data that came from OSM, with a header saying how old it is if any of it is out of date.
// Call it after the last query, or data loaded later won't be counted.
export function sendOsmData(res, queries, data) {
    // Without this, a 304 can make the browser reuse an old response along with its old header
    res.set('Cache-Control', 'no-store');

    if (queries.staleSince) {
        res.set('OSM-Data-As-Of', queries.staleSince.toISOString());
    }

    res.json(data);
}
