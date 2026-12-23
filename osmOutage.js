const outageMs = 30_000;
const refreshIntervalMs = 15 * 60 * 1000;

const quarterHour = (time) => Math.floor(time / refreshIntervalMs);

// Remembers for a short time that OSM can't be reached, so that one page load doesn't wait for every request to fail
export class OsmOutage {
    #failedAt = null;
    #successes = 0;

    // Read this before a request, and pass it to recordFailure if the request fails
    get successes() {
        return this.#successes;
    }

    recordSuccess() {
        this.#successes++;
        this.#failedAt = null;
    }

    // If another request succeeded in the meantime, OSM is up and only this item is failing
    recordFailure(now, successesBefore) {
        if (this.#successes === successesBefore) {
            this.#failedAt = now.getTime();
        }
    }

    // Never lasts into the next quarter hour, as that's when the board refreshes and must try OSM again
    isOngoing(now) {
        if (this.#failedAt === null) return false;

        const time = now.getTime();
        const elapsed = time - this.#failedAt;
        // Negative if the clock has been corrected since
        return elapsed >= 0 && elapsed < outageMs && quarterHour(time) === quarterHour(this.#failedAt);
    }
}
