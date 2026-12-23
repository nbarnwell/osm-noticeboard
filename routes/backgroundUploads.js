import express from 'express';
import { asyncHandler } from '../asyncHandler.js';
import { getUploadProblem, saveBackground } from '../backgrounds.js';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function backgroundUploadRoutes({ backgroundImagesDir }) {
    const router = express.Router();

    router.get('/', (req, res) => {
        res.json({ problem: getUploadProblem(backgroundImagesDir), maxBytes: MAX_UPLOAD_BYTES });
    });

    // The body is one image file, not a form
    router.post('/',
        (req, res, next) => {
            const problem = getUploadProblem(backgroundImagesDir);
            next(problem ? { status: 409, message: problem } : undefined);
        },
        express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES, inflate: false }),
        asyncHandler(async (req, res) => {
            // Without a body, express.raw leaves something other than a Buffer here
            const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
            await saveBackground(backgroundImagesDir, bytes);
            res.status(201).json({ message: 'Photo added' });
        }));

    return router;
}
