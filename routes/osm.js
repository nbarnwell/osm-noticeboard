import express from 'express';
import { selectUpcomingEvents } from '../upcomingEvents.js';
import { getEvenings } from '../evenings.js';
import { getSection } from '../sections.js';
import { getSessionSummary } from '../sessionSummary.js';
import { readNow } from '../nowParameter.js';
import { sendOsmData } from '../osmResponse.js';
import { asyncHandler } from '../asyncHandler.js';

export function osmRoutes({ createQueries }) {
    const router = express.Router();

    router.get('/termsRaw', asyncHandler(async (req, res) => {
        const queries = createQueries();
        const terms = await queries.getTermsRaw();
        res.json(terms);
    }));

    router.get('/terms', asyncHandler(async (req, res) => {
        const queries = createQueries();
        const terms = await queries.getTerms();
        res.json(terms);
    }));

    router.get('/evenings', readNow, asyncHandler(async (req, res) => {
        const { now } = res.locals;

        console.log(`Fetching evenings for: ${now.toISO()}`);

        const queries = createQueries();
        const evenings = await getEvenings(queries, now);

        console.log(`Returning ${evenings.length} evenings for: ${now.toISO()}`);

        sendOsmData(res, queries, evenings);
    }));

    router.get('/session-summary', readNow, asyncHandler(async (req, res) => {
        const queries = createQueries();
        const summary = await getSessionSummary(queries, res.locals.now, req.query.term);

        sendOsmData(res, queries, summary);
    }));

    router.get('/sections/:id', asyncHandler(async (req, res, next) => {
        const queries = createQueries();
        const id = parseInt(req.params.id);
        const section = await getSection(queries, id);

        if (!section) {
            return next({ status: 404, message: `Section ${id} not found` }); // Pass the error to the next middleware
        }

        return sendOsmData(res, queries, section);
    }));

    router.get('/sections/:sectionId/terms/:termId/events', readNow, asyncHandler(async (req, res, next) => {
        const sectionId = parseInt(req.params.sectionId);
        const termId = parseInt(req.params.termId);

        const queries = createQueries();

        // Because OSM isn't limiting the results to the termId supplied, I need to do that here
        const term = (await queries.getTerms(sectionId)).filter(x => x.id === termId)[0];

        const events = (await queries.getEvents(sectionId, termId)).items;

        return sendOsmData(res, queries, selectUpcomingEvents(events, term.startDate, res.locals.now));
    }));

    return router;
}
