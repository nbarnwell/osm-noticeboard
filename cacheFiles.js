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
