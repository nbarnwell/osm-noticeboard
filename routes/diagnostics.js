import express from 'express';
import { asyncHandler } from '../asyncHandler.js';
import { clearCacheFiles } from '../cacheFiles.js';

export function diagnosticsRoutes({ state, cacheDir }) {
    const router = express.Router();

    router.get('/', asyncHandler(async (req, res) => {
        const tokenData = await state.getToken();
        const apiState = await state.getApiState();

        console.log('Diagnostics check - tokenData:', tokenData ? `${tokenData.token.substring(0, 10)}...` : 'null');

        const diagnostics = {
            token: tokenData ? tokenData.token.substring(0, 5) : null,
            apiState: apiState
        };

        res.status(200).json(diagnostics);
    }));

    router.post('/reset-api-state', asyncHandler(async (req, res) => {
        await state.clearApiState();
        res.status(200).json({ message: 'API state reset successfully' });
    }));

    router.post('/delete-token', asyncHandler(async (req, res) => {
        await state.clearToken();
        res.status(200).json({ message: 'Token deleted successfully' });
    }));

    router.post('/clear-cache', asyncHandler(async (req, res) => {
        const filesDeleted = clearCacheFiles(cacheDir);
        res.status(200).json({ message: 'Cache cleared successfully', filesDeleted });
    }));

    return router;
}
