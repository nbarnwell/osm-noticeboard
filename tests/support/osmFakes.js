import fs from 'fs';
import os from 'os';
import path from 'path';
import { Response } from 'node-fetch';
import OsmClient from '../../OsmClient.js';

export const ok = (data) => new Response(JSON.stringify(data), { status: 200 });

export const reply = (status, body = '', headers = {}) => new Response(body, { status, headers });

// In-memory stand-in for the functions exported by appState.js
export function fakeState({ token = 'token-1', apiState = null } = {}) {
    const state = {
        token,
        apiState,
        async initTokenDb() {},
        async saveToken(value) { state.token = value; },
        async getToken() { return state.token === null ? null : { token: state.token }; },
        async clearTokenIfMatches(value) { if (state.token === value) state.token = null; },
        async saveApiState(value) { state.apiState = value; },
        async getApiState() { return state.apiState; }
    };
    return state;
}

// Answers requests in order. An Error is thrown, a function is called, anything else is returned.
export function fakeFetch(...replies) {
    const fetch = async (url, options) => {
        fetch.calls.push({ url: String(url), options });
        if (replies.length === 0) {
            throw new Error(`Unexpected request to ${url}`);
        }
        const next = replies.shift();
        if (next instanceof Error) throw next;
        return typeof next === 'function' ? next() : next;
    };
    fetch.calls = [];
    return fetch;
}

// An OsmClient with a temporary cache folder that is removed when the test ends
export function setup(t, { replies = [], state = fakeState(), ...options } = {}) {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osm-client-test-'));
    t.after(() => fs.rmSync(cacheDir, { recursive: true, force: true }));

    for (const method of ['log', 'warn', 'error']) {
        t.mock.method(console, method, () => {});
    }

    const fetch = fakeFetch(...replies);
    const client = new OsmClient({ fetch, state, cacheDir, retryDelayMs: 0, ...options });
    const cacheFile = path.join(cacheDir, 'api.php_action=getTerms.json');

    const writeCache = (text, { ageMinutes = 0 } = {}) => {
        fs.writeFileSync(cacheFile, text, 'utf-8');
        const modified = new Date(Date.now() - ageMinutes * 60 * 1000);
        fs.utimesSync(cacheFile, modified, modified);
    };

    return { client, fetch, state, cacheDir, cacheFile, writeCache };
}
