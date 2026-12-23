import express from 'express';
import { getVersion } from '../version.js';
import { getBackgroundCandidates } from '../backgrounds.js';

export function boardRoutes({ backgroundImagesDir }) {
    const router = express.Router();

    router.get('/version', (req, res) => {
        res.json({ version: getVersion() });
    });

    router.get('/background', (req, res) => {
        const candidates = getBackgroundCandidates(backgroundImagesDir);
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        res.json({ url: pick.url });
    });

    return router;
}
