import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));

// Get version from .version file
export function getVersion() {
    try {
        const versionFile = path.join(root, '.version');
        if (fs.existsSync(versionFile)) {
            return fs.readFileSync(versionFile, 'utf-8').trim();
        }
        return 'unknown';
    } catch (e) {
        console.error('Error reading version file:', e);
        return 'unknown';
    }
}
