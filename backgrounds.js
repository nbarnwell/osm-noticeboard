import { createHash, randomUUID } from 'crypto';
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
        .filter(name => BACKGROUND_IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase())
            && fs.statSync(path.join(dir, name)).isFile())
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

// The start of the file decides its type, because names and content types can be wrong
function imageExtension(bytes) {
    const text = (start, end) => bytes.toString('latin1', start, end);

    if (text(0, 3) === '\xff\xd8\xff') return '.jpg';
    if (text(0, 8) === '\x89PNG\r\n\x1a\n') return '.png';
    if (text(0, 6) === 'GIF87a' || text(0, 6) === 'GIF89a') return '.gif';
    if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return '.webp';
    return null;
}

// Returns why photos can't be added to the folder, or null if they can
export function getUploadProblem(dir) {
    if (!dir) {
        return 'Photos can\'t be added because no folder is set up for them. '
            + 'Set BACKGROUND_IMAGES_DIR on the server, then restart the noticeboard.';
    }
    if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
        return `Photos can't be added because the folder ${dir} doesn't exist. Create it on the server, then reload this page.`;
    }
    return null;
}

// Naming the file after its contents means an upload can't choose its own path,
// replace a different photo or add the same one twice
export async function saveBackground(dir, bytes) {
    const extension = imageExtension(bytes);
    if (!extension) {
        throw Object.assign(new Error('This isn\'t a JPEG, PNG, WebP or GIF image'), { status: 415 });
    }

    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    const filePath = path.join(dir, `upload-${hash}${extension}`);

    // The board ignores .tmp files, so it can't pick a photo that is only half written
    const tempPath = path.join(dir, `${randomUUID()}.tmp`);
    try {
        await fs.promises.writeFile(tempPath, bytes);
        await fs.promises.rename(tempPath, filePath);
    } catch (error) {
        await fs.promises.rm(tempPath, { force: true }).catch(() => {});
        throw error;
    }
}
