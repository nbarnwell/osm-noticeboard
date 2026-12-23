import path from 'path';
import { fileURLToPath } from 'url';
import { createApp } from './createApp.js';
import { deleteOldCacheFiles } from './cacheFiles.js';

const port = 3000;
const cacheDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cache');
const dayMs = 24 * 60 * 60 * 1000;
const maxCacheAgeMs = 30 * dayMs;

const app = createApp({
    adminUsername: process.env.ADMIN_USERNAME,
    adminPassword: process.env.ADMIN_PASSWORD,
    backgroundImagesDir: process.env.BACKGROUND_IMAGES_DIR,
    cacheDir
});

app.listen(port, () => {
    console.log(`Server is running on http://localhost:${port} -----------------------------------------------------------`);
});

// Stops the SD card filling up with sessions and terms that are no longer shown
const deleteOldFiles = () => deleteOldCacheFiles(cacheDir, maxCacheAgeMs);
deleteOldFiles();
setInterval(deleteOldFiles, dayMs);
