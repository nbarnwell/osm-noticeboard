import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Queries from './Queries.js';
import { handleError } from './errorHandler.js';
import { requireAdmin } from './adminAccess.js';
import { vendorAssets } from './vendorAssets.js';
import * as appState from './appState.js';
import { osmRoutes } from './routes/osm.js';
import { boardRoutes } from './routes/board.js';
import { diagnosticsRoutes } from './routes/diagnostics.js';
import { backgroundUploadRoutes } from './routes/backgroundUploads.js';

const root = path.dirname(fileURLToPath(import.meta.url));

export function createApp({
    adminUsername,
    adminPassword,
    backgroundImagesDir,
    createQueries = () => new Queries(),
    state = appState,
    cacheDir = path.join(root, 'cache')
} = {}) {
    const app = express();

    if (backgroundImagesDir) {
        app.use('/images/backgrounds/external', express.static(backgroundImagesDir));
        if (fs.existsSync(backgroundImagesDir)) {
            console.log(`Serving custom backgrounds from ${backgroundImagesDir}`);
        } else {
            console.warn(`BACKGROUND_IMAGES_DIR is set to ${backgroundImagesDir} but that path does not exist`);
        }
    }

    app.use(express.static(path.join(root, 'public')));
    app.use('/vendor', vendorAssets);

    const adminOnly = requireAdmin({ username: adminUsername, password: adminPassword });

    if (!adminUsername || !adminPassword) {
        console.warn('The diagnostics page is unavailable: set ADMIN_USERNAME and ADMIN_PASSWORD to use it');
    }

    // Kept outside public/ so that express.static can't serve it without the check
    app.get('/diag.html', adminOnly, (req, res) => {
        res.sendFile(path.join(root, 'admin', 'diag.html'));
    });
    app.use('/api/diagnostics/backgrounds', adminOnly, backgroundUploadRoutes({ backgroundImagesDir }));
    app.use('/api/diagnostics', adminOnly, diagnosticsRoutes({ state, cacheDir }));

    app.use('/api', boardRoutes({ backgroundImagesDir }));
    app.use('/api', osmRoutes({ createQueries }));

    app.use(handleError);
    return app;
}
