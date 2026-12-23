import fs from 'fs';
import { randomUUID } from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import qs from 'qs';
import * as appState from './appState.js';
import { OsmOutage } from './osmOutage.js';

const osmClientId = process.env.OSM_client_id;
const osmClientSecret = process.env.OSM_client_secret;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const defaultRequestTimeoutMs = 10_000;
// Used when there is saved data to show instead, or OSM is already known to be unreachable
const defaultQuickRequestTimeoutMs = 3_000;

// Shared, as each request to the noticeboard's server creates its own client
const sharedOutage = new OsmOutage();

const maxRateLimitResetSeconds = 3600;
const defaultRetryAfterSeconds = 60;

// An expected failure when talking to OSM. `retryable` says whether trying again could help.
export class OsmRequestError extends Error {
    constructor(message, { retryable, cause } = {}) {
        super(message, { cause });
        this.name = 'OsmRequestError';
        this.retryable = retryable;
    }
}

// The full response includes the account holder's name and email address, which must not be saved
function selectSectionNames(response) {
    return response.data.sections.map(section => ({
        id: section.section_id,
        groupName: section.group_name,
        sectionName: section.section_name
    }));
}

// Built-in fetch only says "fetch failed", and puts the reason in the cause
function describeError(error) {
    const reason = error.cause?.message || error.cause?.code;
    return reason ? `${error.message}: ${reason}` : error.message;
}

class OsmClient {
    // Static promise to ensure only one token acquisition happens at a time
    static #tokenAcquisitionPromise = null;
    
    #fetch;
    #state;
    #retryDelayMs;
    #requestTimeoutMs;
    #quickRequestTimeoutMs;
    #outage;
    #now;
    #staleSince = null;

    constructor({
        fetch: fetchImpl = fetch,
        state = appState,
        cacheDir = path.join(__dirname, 'cache'),
        retryDelayMs = 1000,
        now = () => new Date(),
        requestTimeoutMs = defaultRequestTimeoutMs,
        quickRequestTimeoutMs = defaultQuickRequestTimeoutMs,
        outage = sharedOutage
    } = {}) {
        this.#fetch = fetchImpl;
        this.#state = state;
        this.#retryDelayMs = retryDelayMs;
        this.#now = now;
        this.#requestTimeoutMs = requestTimeoutMs;
        this.#quickRequestTimeoutMs = quickRequestTimeoutMs;
        this.#outage = outage;

        this.osmRoot = 'https://www.onlinescoutmanager.co.uk'

        this.CACHE_DIR = cacheDir;
        this.cacheDuration = 15 * 60 * 1000;

        // Ensure cache directory exists
        fs.promises.mkdir(this.CACHE_DIR, { recursive: true }).catch(console.error);
        // Ensure token DB exists
        this.#state.initTokenDb().catch(console.error);
    }

    // When the oldest out-of-date response returned by this client was saved, or null if there were none
    get staleSince() {
        return this.#staleSince;
    }

    // The names are only for the header, so old ones don't make the board's information out of date
    async getSectionNames() {
        return await this.#fetchWithCache('oauth/resource', { select: selectSectionNames, countAsStale: false });
    }

    async getSectionConfig() {
        return await this.#fetchWithCache('api.php?action=getSectionConfig');
    }

    async getTerms() {
        return await this.#fetchWithCache('api.php?action=getTerms');
    }

    async getProgrammeDetail(sectionId, termId, eveningId) {
        return await this.#fetchWithCache(`ext/programme/?action=getProgramme&eveningid=${parseInt(eveningId)}&sectionid=${parseInt(sectionId)}&termid=${parseInt(termId)}`);
    }

    async getProgramme(sectionId, termId) {
        return await this.#fetchWithCache(`ext/programme/?action=getProgramme&sectionid=${parseInt(sectionId)}&termid=${parseInt(termId)}`);
    }

    async getProgrammeSummary(sectionId, termId) {
        return await this.#fetchWithCache(`ext/programme/?action=getProgrammeSummary&sectionid=${parseInt(sectionId)}&termid=${parseInt(termId)}&verbose=1`);
    }

    async getEvents(sectionId, termId) {
        return await this.#fetchWithCache(`ext/events/summary/?action=get&sectionid=${parseInt(sectionId)}&termid=${parseInt(termId)}`);
    }

    async #fetchWithCache(url, { select = data => data, countAsStale = true } = {}) {
        // Replace only illegal filename characters for Windows/Unix
        // Windows: < > : " / \ | ? * and control chars; Unix: /
        const safeFilename = url.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
        const cacheFile = path.join(this.CACHE_DIR, safeFilename + '.json');

        try {
            const stats = await fs.promises.stat(cacheFile);
            if (this.#now() - stats.mtimeMs < this.cacheDuration) {
                console.log(`Returning cached response from ${cacheFile} for ${url}`);
                const data = await fs.promises.readFile(cacheFile, 'utf-8');
                return JSON.parse(data);
            } else {
                // Kept on disk as a fallback in case OSM can't be reached
                console.log(`Cache expired: ${cacheFile}`);
            }
        } catch (error) {
            if (error.code !== 'ENOENT') console.error('Error checking cache:', error);
        }

        return this.#fetchAndCache(url, cacheFile, { select, countAsStale });
    }

    // Private method: Fetch from API and store in cache, falling back to stale data
    async #fetchAndCache(url, cacheFile, { select, countAsStale }) {
        console.log(`OsmClient.#fetchAndCache: ${url}, ${cacheFile}`);

        const stale = await this.#readStaleCache(cacheFile);
        const inOutage = this.#outage.isOngoing(this.#now());

        if (stale && inOutage) {
            console.log(`OsmClient.#fetchAndCache: OSM couldn't be reached a moment ago, so not trying ${url}`);
            return this.#useStale(url, stale, countAsStale);
        }

        const successesBefore = this.#outage.successes;
        try {
            const data = await this.#fetchWithRetry(url, cacheFile, select, {
                timeoutMs: stale || inOutage ? this.#quickRequestTimeoutMs : this.#requestTimeoutMs,
                retry: !inOutage
            });
            this.#outage.recordSuccess();
            return data;
        } catch (error) {
            console.error(`OsmClient.#fetchAndCache: Unable to fetch ${url}`, error);

            // Other errors, such as a refusal, don't mean that OSM is down
            if (error instanceof OsmRequestError && error.retryable) {
                this.#outage.recordFailure(this.#now(), successesBefore);
            }

            if (!stale) {
                console.error(`OsmClient.#fetchAndCache: No usable data or cache for ${url}`);
                throw error;
            }
            return this.#useStale(url, stale, countAsStale);
        }
    }

    #useStale(url, stale, countAsStale) {
        console.warn(`OsmClient.#useStale: Using stale data for ${url}, ${stale.ageMinutes} minutes old`);
        if (countAsStale && (this.#staleSince === null || stale.savedAt < this.#staleSince)) {
            this.#staleSince = stale.savedAt;
        }
        return stale.data;
    }

    async #fetchWithRetry(url, cacheFile, select, { timeoutMs, retry }) {
        try {
            return await this.#fetchFresh(url, cacheFile, select, timeoutMs);
        } catch (error) {
            if (!retry || !(error instanceof OsmRequestError && error.retryable)) throw error;

            console.log(`OsmClient.#fetchWithRetry: ${error.message}. Retrying ${url} after ${this.#retryDelayMs}ms...`);
            await new Promise(r => setTimeout(r, this.#retryDelayMs));
            return await this.#fetchFresh(url, cacheFile, select, timeoutMs);
        }
    }

    async #fetchFresh(url, cacheFile, select, timeoutMs) {
        const response = await this.#callOsm(url, timeoutMs);

        let data;
        try {
            const text = (await response.text()).replace(/^var data_holder = /, '');
            data = JSON.parse(text);
        } catch (error) {
            throw new OsmRequestError(`Unable to read the response for ${url}: ${describeError(error)}`, { retryable: true, cause: error });
        }

        // OSM can report a failure with a 200 OK, which must not replace saved data
        if (data?.status === false) {
            throw new OsmRequestError(`OSM refused ${url}: ${data.error?.code} ${data.error?.message}`, { retryable: false });
        }

        let selected;
        try {
            selected = select(data);
        } catch (error) {
            throw new OsmRequestError(`Unexpected response for ${url}: ${error.message}`, { retryable: false, cause: error });
        }

        await this.#writeCache(cacheFile, JSON.stringify(selected));
        return selected;
    }

    // Writes beside the cache file and renames over it, so a failed write can't damage the old data
    async #writeCache(cacheFile, text) {
        const tempFile = `${cacheFile}.${randomUUID()}.tmp`;
        try {
            await fs.promises.writeFile(tempFile, text, 'utf-8');
            await fs.promises.rename(tempFile, cacheFile);
        } catch (error) {
            console.error(`OsmClient.#writeCache: Unable to save ${cacheFile}`, error);
            await fs.promises.rm(tempFile, { force: true }).catch(console.error);
        }
    }

    // Returns null if there's no usable file. The data is wrapped, as it may itself be null.
    async #readStaleCache(cacheFile) {
        try {
            const stats = await fs.promises.stat(cacheFile);
            const data = JSON.parse(await fs.promises.readFile(cacheFile, 'utf-8'));
            return { data, savedAt: stats.mtime, ageMinutes: Math.round((this.#now() - stats.mtimeMs) / 60_000) };
        } catch (error) {
            if (error.code !== 'ENOENT') {
                console.error(`OsmClient.#readStaleCache: Unable to read cache file ${cacheFile}`, error);
            }
            return null;
        }
    }

    // fetch with a time limit, reporting network failures and timeouts as retryable
    async #request(url, options, timeoutMs) {
        try {
            return await this.#fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
        } catch (error) {
            throw new OsmRequestError(`Request to ${url} failed: ${describeError(error)}`, { retryable: true, cause: error });
        }
    }

    async #callOsm(url, timeoutMs, tokenRefreshed = false) {
        const fullUrl = new URL(url, this.osmRoot);
        const token = await this.#getOsmToken(timeoutMs);

        if (!(await this.#apiStateIsGood())) {
            throw new OsmRequestError("API state indicates failure", { retryable: false });
        }

        const response = await this.#request(fullUrl.toString(), {
            method: 'GET',
            headers: {
                'Authorization': 'Bearer ' + token
            },
        }, timeoutMs);

        // Saved before anything else, so a 403 still records rate limits and blocking
        await this.#saveApiState(response);

        // OSM rejects an expired token with a 403. Only one refresh, as a 403 can also mean no permission.
        if (response.status === 403 && !tokenRefreshed) {
            console.log("Token rejected, refreshing token...");
            await this.#clearTokenData(token);
            return this.#callOsm(url, timeoutMs, true);
        }

        if (!response.ok) {
            throw new OsmRequestError(`Error: ${response.status} ${response.statusText} for ${fullUrl}`, { retryable: response.status >= 500 });
        }
    
        return response;
    }

    async #getOsmToken(timeoutMs) {
        // First, try to get existing token
        const tokenData = await this.#getTokenData();
        if (tokenData !== null) {
            return tokenData.token;
        }

        // If no token exists, use a lock to ensure only one acquisition happens at a time
        if (OsmClient.#tokenAcquisitionPromise) {
            console.log("Token acquisition already in progress, waiting...");
            await OsmClient.#tokenAcquisitionPromise;
            
            // After waiting, try to get the token again (another request may have acquired it)
            const newTokenData = await this.#getTokenData();
            if (newTokenData !== null) {
                console.log("Using token acquired by another request");
                return newTokenData.token;
            }
        }

        // Create a new acquisition promise that others can wait on
        OsmClient.#tokenAcquisitionPromise = (async () => {
            try {
                console.log("Acquiring new token from OSM...");
                
                if (!(await this.#apiStateIsGood())) {
                    throw new OsmRequestError("API state indicates failure", { retryable: false });
                }

                const body = qs.stringify({
                    grant_type: 'client_credentials',
                    client_id: osmClientId,
                    client_secret: osmClientSecret,
                    scope: 'section:programme:read section:event:read'
                });

                const response = await this.#request('https://www.onlinescoutmanager.co.uk/oauth/token', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/x-www-form-urlencoded',
                    },
                    body: body,
                }, timeoutMs);

                await this.#saveApiState(response);

                if (!response.ok) {
                    console.error("Unable to authenticate with OSM: ", response.statusText);
                    throw new OsmRequestError(`Unable to Authenticate with OSM: ${response.status}`, { retryable: response.status >= 500 });
                }

                let data;
                try {
                    data = await response.json();
                } catch (error) {
                    throw new OsmRequestError(`Unable to read the token response: ${describeError(error)}`, { retryable: true, cause: error });
                }
                
                await this.#saveTokenData(data.access_token);

                return data.access_token;
            } finally {
                // Clear the promise after completion (success or failure)
                OsmClient.#tokenAcquisitionPromise = null;
            }
        })();

        return await OsmClient.#tokenAcquisitionPromise;
    }

    async #saveTokenData(token) {
        await this.#state.saveToken(token);
    }

    async #getTokenData() {
        return await this.#state.getToken();
    }

    // Only clears the rejected token, as a parallel request may already have saved a new one
    async #clearTokenData(rejectedToken) {
        await this.#state.clearTokenIfMatches(rejectedToken);
    }

    async #saveApiState(response, responseBody = null) {
        const tooManyRequests = response.status === 429;
        let retryAfterSeconds = 0;
        if (tooManyRequests) {
            const header = parseInt(response.headers.get('Retry-After'));
            retryAfterSeconds = Number.isNaN(header) ? defaultRetryAfterSeconds : header;
        }
        const date = this.#now();
        const blockedHeader = response.headers.get('X-Blocked');
        
        // If no body provided, read it (for error responses)
        let bodyText = responseBody;
        if (!bodyText && !response.ok) {
            try {
                bodyText = await response.text();
                // Limit body size to prevent huge storage
                if (bodyText.length > 5000) {
                    bodyText = bodyText.substring(0, 5000) + '... (truncated)';
                }
            } catch (e) {
                bodyText = '(unable to capture response body)';
            }
        }
        
        const osmApiState = {
            LastCallTime: date,
            TooManyRequests: tooManyRequests,
            RetryAfterSeconds: retryAfterSeconds,
            RetryAfterTime: new Date(date.getTime() + retryAfterSeconds * 1000),
            RateLimitLimit: parseInt(response.headers.get('X-RateLimit-Limit')),
            RateLimitRemaining: parseInt(response.headers.get('X-RateLimit-Remaining')),
            RateLimitReset: parseInt(response.headers.get('X-RateLimit-Reset')),
            Blocked: blockedHeader === 'true' || blockedHeader === '1',
            LastResponseBody: bodyText || null
        };

        await this.#state.saveApiState(osmApiState);
    }

    async #apiStateIsGood() {
        const previousApiState = await this.#state.getApiState();

        if (!previousApiState) {
            // Assume we can at least try if we have no data suggesting otherwise
            console.log("No API state found");
            return true;
        }

        if (previousApiState.Blocked) {
            console.error("Client is blocked");
            return false;
        }

        const date = this.#now();
        if (previousApiState.TooManyRequests && date < previousApiState.RetryAfterTime) {
            console.error("Can't try again until ", previousApiState.RetryAfterTime)
            return false;
        }

        if (previousApiState.RateLimitRemaining !== null && previousApiState.RateLimitRemaining < 5) {
            // RateLimitReset is the number of seconds that were left in the window at the last call.
            // A last call dated in the future means the clock has been corrected, so don't wait on it.
            const { LastCallTime, RateLimitReset } = previousApiState;
            const resetSeconds = Number.isFinite(RateLimitReset)
                ? Math.min(RateLimitReset, maxRateLimitResetSeconds)
                : maxRateLimitResetSeconds;
            const resumeTime = new Date(LastCallTime.getTime() + resetSeconds * 1000);

            if (LastCallTime <= date && date < resumeTime) {
                console.error("Less than 5 OSM API calls remaining, waiting until ", resumeTime);
                return false;
            }
        }
    
        return true;
    }

    // Private method: Cleanup old cache files
    async #cleanupOldCache() {
        try {
            const files = await fs.promises.readdir(this.CACHE_DIR);
            const now = new Date();

            for (const file of files) {
                const filePath = path.join(this.CACHE_DIR, file);
                const stats = await fs.promises.stat(filePath);

                if (now - stats.mtimeMs > this.cacheDuration * 2) {
                    await fs.promises.unlink(filePath);
                    console.log(`Deleted old cache file: ${file}`);
                }
            }
        } catch (error) {
            console.error('Error cleaning cache:', error);
        }
    }
}

export default OsmClient;