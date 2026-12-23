import express from 'express';
import fs from 'fs';
import path from 'path';
import cookieParser from 'cookie-parser';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import Queries from './Queries.js';
import { selectUpcomingEvents } from './upcomingEvents.js';
import { getEvenings } from './evenings.js';
import { readNow } from './nowParameter.js';
import { handleError } from './errorHandler.js';
import { sendOsmData } from './osmResponse.js';
import { requireAdmin } from './adminAccess.js';
import { vendorAssets } from './vendorAssets.js';
import { getToken, getApiState, clearToken, clearApiState, clearAllState } from './appState.js';
import { start } from 'repl';

const app = express();
const port = 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const osmClientId = process.env.OSM_client_id;
const osmClientSecret = process.env.OSM_client_secret;

const DEFAULT_BACKGROUNDS_DIR = path.join(__dirname, 'public', 'images', 'backgrounds');
const EXTERNAL_BACKGROUNDS_DIR = process.env.BACKGROUND_IMAGES_DIR;
const BACKGROUND_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const DEFAULT_BACKGROUND_URL = '/images/backgrounds/background.jpg';

function listBackgroundFiles(dir) {
    if (!dir || !fs.existsSync(dir)) {
        return [];
    }

    return fs.readdirSync(dir)
        .filter(name => {
            const filePath = path.join(dir, name);
            return fs.statSync(filePath).isFile()
                && BACKGROUND_IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase());
        })
        .sort();
}

function getBackgroundCandidates() {
    const externalFiles = listBackgroundFiles(EXTERNAL_BACKGROUNDS_DIR);
    if (externalFiles.length > 0) {
        return externalFiles.map(name => ({
            url: `/images/backgrounds/external/${encodeURIComponent(name)}`
        }));
    }

    const defaultFiles = listBackgroundFiles(DEFAULT_BACKGROUNDS_DIR);
    if (defaultFiles.length > 0) {
        return defaultFiles.map(name => ({
            url: `/images/backgrounds/${encodeURIComponent(name)}`
        }));
    }

    return [{ url: DEFAULT_BACKGROUND_URL }];
}

if (EXTERNAL_BACKGROUNDS_DIR) {
    if (fs.existsSync(EXTERNAL_BACKGROUNDS_DIR)) {
        app.use('/images/backgrounds/external', express.static(EXTERNAL_BACKGROUNDS_DIR));
        console.log(`Serving custom backgrounds from ${EXTERNAL_BACKGROUNDS_DIR}`);
    } else {
        console.warn(`BACKGROUND_IMAGES_DIR is set to ${EXTERNAL_BACKGROUNDS_DIR} but that path does not exist`);
    }
}

app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor', vendorAssets);
app.use(cookieParser());

const adminOnly = requireAdmin({
    username: process.env.ADMIN_USERNAME,
    password: process.env.ADMIN_PASSWORD
});

if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
    console.warn('The diagnostics page is unavailable: set ADMIN_USERNAME and ADMIN_PASSWORD to use it');
}

// Kept outside public/ so that express.static can't serve it without the check
app.get('/diag.html', adminOnly, (req, res) => {
    res.sendFile(path.join(__dirname, 'admin', 'diag.html'));
});

app.use('/api/diagnostics', adminOnly);

const asyncHandler = fn => (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
};

// Get version from .version file
function getVersion() {
    try {
        const versionFile = path.join(__dirname, '.version');
        if (fs.existsSync(versionFile)) {
            return fs.readFileSync(versionFile, 'utf-8').trim();
        }
        return 'unknown';
    } catch (e) {
        console.error('Error reading version file:', e);
        return 'unknown';
    }
}

app.get('/api/version', (req, res) => {
    res.json({ version: getVersion() });
});

app.get('/api/background', (req, res) => {
    const candidates = getBackgroundCandidates();
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    res.json({ url: pick.url });
});

app.get('/api/startup', asyncHandler(async (req, res) => {
    const queries = new Queries();
    const terms = await queries.getStartup();
    res.json(terms);
}));

app.get('/api/termsRaw', asyncHandler(async (req, res) => {
    const queries = new Queries();
    const terms = await queries.getTermsRaw();
    res.json(terms);
}));

app.get('/api/terms', asyncHandler(async (req, res) => {
    const queries = new Queries();
    const terms = await queries.getTerms();
    res.json(terms);
}));

app.get('/api/evenings', readNow, asyncHandler(async (req, res) => {
    const { now } = res.locals;

    console.log(`Fetching evenings for: ${now.toISO()}`);

    const queries = new Queries();
    const evenings = await getEvenings(queries, now);

    console.log(`Returning ${evenings.length} evenings for: ${now.toISO()}`);

    sendOsmData(res, queries, evenings);
}));

app.get('/api/sections/:id', asyncHandler(async (req, res, next) => {
    const queries = new Queries();
    const sections = await queries.getSections();
    const sectionMap = new Map(sections.map(x => [x.id, x]));
    const id = parseInt(req.params.id);
    const section = sectionMap.get(id);

    if (section) {
        const startupInfo = await queries.getStartup();
        const sectionAdditionalInfo = startupInfo.data.globals.roles.find(r => r.sectionid == id);
        section.groupName = sectionAdditionalInfo?.groupname || section.groupname;
        section.sectionName = sectionAdditionalInfo?.sectionname || section.sectionname;
        return sendOsmData(res, queries, section);
    } else {
        return next({ status: 404, message: `Section ${id} not found` }); // Pass the error to the next middleware
    }
}));

app.get('/api/sections/:sectionId/terms/:termId/events', readNow, asyncHandler(async (req, res, next) => {
    const sectionId = parseInt(req.params.sectionId);
    const termId = parseInt(req.params.termId);

    const queries = new Queries();

    // Because OSM isn't limiting the results to the termId supplied, I need to do that here
    const term = (await queries.getTerms(sectionId)).filter(x => x.id === termId)[0];

    const events = (await queries.getEvents(sectionId, termId)).items;

    return sendOsmData(res, queries, selectUpcomingEvents(events, term.startDate, res.locals.now));
}));

app.get('/api/diagnostics', asyncHandler(async (req, res) => {
    const tokenData = await getToken();
    const apiState = await getApiState();
    
    console.log('Diagnostics check - tokenData:', tokenData ? `${tokenData.token.substring(0, 10)}...` : 'null');
    
    const diagnostics = {
        token: tokenData ? tokenData.token.substring(0, 5) : null,
        apiState: apiState
    };
    
    res.status(200).json(diagnostics);
}));

app.post('/api/diagnostics/reset-api-state', asyncHandler(async (req, res) => {
    await clearApiState();
    res.status(200).json({ message: 'API state reset successfully' });
}));

app.post('/api/diagnostics/delete-token', asyncHandler(async (req, res) => {
    await clearToken();
    res.status(200).json({ message: 'Token deleted successfully' });
}));

app.post('/api/diagnostics/clear-cache', asyncHandler(async (req, res) => {
    const cacheDir = path.join(__dirname, 'cache');
    let filesDeleted = 0;
    
    if (fs.existsSync(cacheDir)) {
        const files = fs.readdirSync(cacheDir);
        for (const file of files) {
            const filePath = path.join(cacheDir, file);
            const stat = fs.statSync(filePath);
            
            // Only delete .json files, not the database files
            if (stat.isFile() && file.endsWith('.json')) {
                fs.unlinkSync(filePath);
                filesDeleted++;
            }
        }
    }
    
    res.status(200).json({ message: 'Cache cleared successfully', filesDeleted });
}));

app.use(handleError);

app.listen(port, () => {
    console.log(`Server is running on http://localhost:${port} -----------------------------------------------------------`);
});