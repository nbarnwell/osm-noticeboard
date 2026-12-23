# Delete old saved OSM responses automatically (GitHub #1)

## Goal

Stop `cache/` slowly filling the Raspberry Pi's SD card. Every section, term and session gets its own file, and nothing removes the ones the board has stopped using. Delete saved responses more than 30 days old, without losing the saved data the board shows when OSM can't be reached.

## Steps

1. **`cacheFiles.js`**: add this function below `clearCacheFiles`, which stays as it is.

    ```js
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
    ```

    With no `.json` files, `newest` is `-Infinity`, so nothing is deleted. That is intended.

2. **`app.js`**: run it at startup and then once a day.
    - Import `path`, `fileURLToPath` from `url`, and `deleteOldCacheFiles`.
    - Add these constants, and pass `cacheDir` to `createApp` as well, so both use the same folder:

        ```js
        const cacheDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cache');
        const dayMs = 24 * 60 * 60 * 1000;
        const maxCacheAgeMs = 30 * dayMs;
        ```
    - After `app.listen(...)`:

        ```js
        // Stops the SD card filling up with sessions and terms that are no longer shown
        const deleteOldFiles = () => deleteOldCacheFiles(cacheDir, maxCacheAgeMs);
        deleteOldFiles();
        setInterval(deleteOldFiles, dayMs);
        ```
    - Leave the `cacheDir` default in `createApp.js:22` alone.

3. **`OsmClient.js:456-474`**: delete the unused `#cleanupOldCache()`, its comment and the blank line before it. Change nothing else there.

4. **`README.md`**, "When Online Scout Manager is unavailable": add this paragraph at the end of the section, before "Working without an internet connection":

    > Saved responses that haven't been updated for 30 days are deleted when the app starts and once a day, so they don't fill the SD card. The 30 days are counted back from the newest saved response, so nothing is deleted while OSM can't be reached.

5. **Tests** in `tests/cacheFiles.test.js`, using its `folder(t)` helper. Set file dates with `fs.utimesSync` and pass a fixed `now`:
    - A `.json` file 31 days older than the newest is deleted and counted; one 29 days older is kept.
    - All files are kept when the newest is itself 60 days before `now` (a long time offline).
    - An old `x.json.<uuid>.tmp` is deleted; a new one is kept.
    - Old `token.db`, `token.db-wal`, `token.db-shm` and a folder named `sub.json` are kept.
    - A file dated a year after `now` doesn't cause files from the last 30 days to be deleted.
    - An empty folder and a missing folder both return 0 without throwing.

## Decisions and rejected alternatives

- **30 days** (user's decision), as the only aim is to stop the SD card filling up.
- **Age is counted from the newest saved response, not from today.** Counting from today would delete everything after 30 days offline and leave the board blank, undoing #35 and #36.
- **Don't revive `#cleanupOldCache`.** It deletes every file more than 30 minutes old, which would include the data needed offline and `token.db`, which holds the OSM sign-in.
- **No environment variable to turn it off,** although the issue suggests one. That made sense when files were deleted after 30 minutes. At 30 days there is no reason to turn it off.
- **In `cacheFiles.js`, started by `app.js`,** not in `OsmClient`, which is created anew for each request. `createApp` doesn't start it either, so tests don't start timers.
- **Synchronous file calls,** as in `clearCacheFiles`. There are only a few hundred files, and the server can't replace one between the check and the delete.
- **No new packages, modules or layers.** `clearCacheFiles` isn't merged with this, because the two have different rules.

## Gotchas

- A file's modified time is when it was last fetched. Anything the board still uses is fetched again after 15 minutes, so only unused files get old while OSM is working.
- If OSM refuses one particular request for more than 30 days while others work, that saved response is deleted. This is accepted.
- `cache/` holds the live database as well as real data. Never delete the folder, and don't copy its contents into tests or messages.
- The old `ext_generic_startup__action=getDataPayload.json`, left over from #37, will be deleted once it is 30 days old. That is fine.

## Verification

### Automated

`npm test` passes, including the 237 existing tests.

### Run by impl-osm

If port 3000 is in use, ask the user to stop that server. Stop only servers you started.

1. Note the number of files in `cache/`. Start `node app.js` and load the board once, so there is a recent response. Stop the server.
2. Create two dummy files containing `{}`: `cache/cleanup-test-old.json`, dated 40 days ago, and `cache/cleanup-test-recent.json`, dated 20 days ago. In PowerShell, set each date with `(Get-Item <path>).LastWriteTime = (Get-Date).AddDays(-40)`.
3. Start `node app.js`. The log says `Deleted 1 old files from ...`. The old dummy is gone, and the recent one, `token.db` and the real responses are still there.
4. Load the board. It shows its sessions with no gold bar.
5. Stop the server and delete `cache/cleanup-test-recent.json`.

If the log reports more than one file deleted, check whether other files really were over 30 days old before going on.

### Commit and deployment

Set the entry in `Plans/WIP.md` to `In progress`, then `Awaiting verification`, and report the results to plan-osm. Don't commit until the user has checked the result and said so. Use `Refs #1` in the commit message, not `Fixes`, so the issue stays open until the Pi has been checked.

On the Pi, run `~/osm-noticeboard/scripts/update.sh` and check the board loads. `journalctl -u osm-noticeboard` shows a "Deleted" line only if there were old files to remove. This joins the visit already planned for the other issues.
