import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_BACKGROUNDS_DIR = path.join(root, 'public', 'images', 'backgrounds');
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

export function getBackgroundCandidates(externalDir) {
    const externalFiles = listBackgroundFiles(externalDir);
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
