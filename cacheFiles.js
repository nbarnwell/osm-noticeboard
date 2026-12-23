import fs from 'fs';
import path from 'path';

// Deletes the .json files directly inside the folder and returns how many there were
export function clearCacheFiles(cacheDir) {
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

    return filesDeleted;
}

// Deletes saved responses, and temporary files left by interrupted writes, that are much older than
// the newest saved response. Comparing with the newest, rather than only with today, keeps
// everything while OSM can't be reached, however long that lasts.
export function deleteOldCacheFiles(cacheDir, maxAgeMs, now = Date.now()) {
    let filesDeleted = 0;

    try {
        const files = fs.readdirSync(cacheDir, { withFileTypes: true })
            .filter(entry => entry.isFile() && /\.json(\..+\.tmp)?$/.test(entry.name))
            .map(entry => {
                const filePath = path.join(cacheDir, entry.name);
                return { filePath, savedAt: fs.statSync(filePath).mtimeMs };
            });

        const newest = Math.max(...files.filter(file => file.filePath.endsWith('.json')).map(file => file.savedAt));
        // A file dated in the future means the clock was wrong, so it mustn't make the others look old
        const cutoff = Math.min(newest, now) - maxAgeMs;

        for (const { filePath, savedAt } of files) {
            if (savedAt < cutoff) {
                fs.unlinkSync(filePath);
                filesDeleted++;
            }
        }
    } catch (error) {
        // Runs on a timer, where an uncaught error would stop the server
        console.error(`Unable to delete old files from ${cacheDir}`, error);
    }

    if (filesDeleted > 0) console.log(`Deleted ${filesDeleted} old files from ${cacheDir}`);
    return filesDeleted;
}
