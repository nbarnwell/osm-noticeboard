# Get section names from a request OSM still accepts (#37)

Implement with the **implement-plan** skill.

## Goal

The board's header shows a group name and a section name, such as "1st Worcester" and "Panther Pack". They come from OSM's startup request, which OSM stopped accepting on 23 December 2026 (`405 Method Not Allowed`). The board now relies on saved names and shows the "out of date" warning bar even when the programme is fresh. With no saved names, no programme loads at all.

Get the names from `oauth/resource` instead, and make them optional, so that losing them can never stop the programme or cause the warning bar.

## Steps

1. **`OsmClient.js`: replace `getStartup()`** (lines 64-66) with:
   ```js
    // The names are only for the header, so old ones don't make the board's information out of date
    async getSectionNames() {
        return await this.#fetchWithCache('oauth/resource', { select: selectSectionNames, countAsStale: false });
    }
   ```
   Above `class OsmClient`, add:
   ```js
   // The full response includes the account holder's name and email address, which must not be saved
   function selectSectionNames(response) {
       return response.data.sections.map(section => ({
           id: section.section_id,
           groupName: section.group_name,
           sectionName: section.section_name
       }));
   }
   ```
2. **`OsmClient.js`: pass the options through.**
   - `#fetchWithCache(url, { select = data => data, countAsStale = true } = {})` passes both to `#fetchAndCache(url, cacheFile, { select, countAsStale })`.
   - `#fetchAndCache` passes `select` to `#fetchWithRetry(url, cacheFile, select)`, which passes it to both of its `#fetchFresh(url, cacheFile, select)` calls.
   - In `#fetchAndCache`, only update `#staleSince` if `countAsStale` is true. Keep the "Using stale data" log line in both cases.
3. **`OsmClient.js`: replace the body of `#fetchFresh`** with:
   ```js
        const response = await this.#callOsm(url);

        let data;
        try {
            const text = (await response.text()).replace(/^var data_holder = /, '');
            data = JSON.parse(text);
        } catch (error) {
            throw new OsmRequestError(`Unable to read the response for ${url}: ${error.message}`, { retryable: true, cause: error });
        }

        // OSM can report a failure with a 200 OK, which must not replace saved data
        if (data?.status === false) {
            throw new OsmRequestError(`OSM refused ${url}: ${data.error?.code} ${data.error?.message}`, { retryable: false });
        }

        let selected;
        try {
            selected = select(data);
        } catch (error) {
            throw new OsmRequestError(`Unexpected response for ${url}: ${error.message}`, { retryable: false, cause: error });
        }

        await this.#writeCache(cacheFile, JSON.stringify(selected));
        return selected;
   ```
4. **`Queries.js`**: replace `getStartup` with:
   ```js
    getSectionNames = async function () {
        return await this.osmClient.getSectionNames();
    }
   ```
5. **Create `sections.js`** in the repo root, in the style of `evenings.js`:
   ```js
   // The section with this ID, or null if there isn't one.
   // The names are optional: without them the group name falls back to the one in the section's settings.
   export async function getSection(queries, id) {
       const section = (await queries.getSections()).find(x => x.id === id);

       if (!section) {
           return null;
       }

       const names = await findNames(queries, id);
       return {
           ...section,
           groupName: names?.groupName || section.groupName,
           sectionName: names?.sectionName
       };
   }

   async function findNames(queries, id) {
       try {
           return (await queries.getSectionNames()).find(x => x.id === id);
       } catch (error) {
           console.warn(`Showing section ${id} without its name: ${error.message}`);
           return undefined;
       }
   }
   ```
6. **`app.js`**:
   - Add `import { getSection } from './sections.js';` with the other local imports.
   - Delete the `/api/startup` route (lines 120-124).
   - Replace the `/api/sections/:id` route (lines 151-167) with:
     ```js
     app.get('/api/sections/:id', asyncHandler(async (req, res, next) => {
         const queries = new Queries();
         const id = parseInt(req.params.id);
         const section = await getSection(queries, id);

         if (!section) {
             return next({ status: 404, message: `Section ${id} not found` }); // Pass the error to the next middleware
         }

         return sendOsmData(res, queries, section);
     }));
     ```
7. **`public/dev.js` and `public/dev.html`**: delete `loadStartup()` with its comment, and the "Load Startup Info" button. Leave the page's other functions alone.
8. **`README.md`**, at the end of the first paragraph of "When Online Scout Manager is unavailable", add that the group and section names in the header are optional: if only they can't be loaded, the board still shows the programme, without the gold bar.

`public/index.js` needs no change: `toTitleCase` already turns a missing name into an empty string.

## Tests to add

- **`tests/osmClient.retry.test.js`**: a 200 reply of `{"status":false,"error":{"code":"access-error-3","message":"No access"},"data":[]}` isn't retried, returns the stale data, and leaves the saved file unchanged. With no saved file, it rejects with an `OsmRequestError`.
- **New `tests/osmClient.sectionNames.test.js`**, using `setup` from `tests/support/osmFakes.js`. The saved file is `oauth_resource.json` in `cacheDir`, and `writeCache` can't be used because it only writes the terms file. Use made-up names and an invented email address:
  - It requests `https://www.onlinescoutmanager.co.uk/oauth/resource` with GET, and returns `id`, `groupName` and `sectionName`.
  - The saved file contains only those three fields. The reply's `full_name` and `email` aren't in it.
  - When the request fails, saved names are returned and `client.staleSince` stays `null`.
  - A reply with no `data.sections` returns the saved names, without a retry and without changing the saved file.
- **New `tests/sections.test.js`**, with a fake `queries` object as in `tests/evenings.test.js`:
  - Names are used when they load.
  - When `getSectionNames` rejects, or has no entry for the section, the group name comes from `getSections` and there is no section name. The section's other fields are still returned.
  - An unknown ID gives `null`, and the names aren't requested.
  - An error from `getSections` is still thrown.
- **`tests/noticeboardStartup.test.js`**: a section with no `sectionName` still loads the board, with an empty section name and no warning.

All existing tests must still pass unchanged.

## Decisions and rejected alternatives

- **`oauth/resource`, not a `POST` to the startup address.** OSM only answers that `POST` with a CSRF token from a signed-in browser session. With the noticeboard's token it replies "You do not have access to this resource". Imitating a browser session would mean storing someone's sign-in.
- **`oauth/resource`, not `api.php?action=getUserRoles`.** Both have the names. `oauth/resource` is meant for apps, while the other serves OSM's own pages, which can change without notice.
- **Without names, show the group name from the section's settings and leave the section name blank.** The section's logo still says which section it is. A section type such as "earlyyears" would look odd as a name, and there are two Cub packs.
- **Old names don't count as stale data,** because they rarely change and the warning bar is about the programme.
- **Pick the needed fields before saving,** so that personal details never reach the cache folder.
- **`status: false` is checked for every OSM request,** not only this one, because any of them could be changed in the same way. It isn't retried, because it is a refusal and not a brief fault.
- **A separate `sections.js`,** so that the fallback can be tested without starting the server, as `evenings.js` does. No wider restructuring is needed.

## Edge cases and gotchas

- Tested on 23 December 2026 with the noticeboard's own token: `oauth/resource` returns `{ status: true, error: null, data: { sections: [...] } }`. Its group and section names match the old ones for all six sections, and `section_id` is a number.
- Saved files are now rewritten with `JSON.stringify` instead of keeping OSM's exact text. Existing tests that compare file contents already expect that form.
- `data` can be `null` or an array, so keep the `?.` in `data?.status`.
- Never log the `oauth/resource` response or put its contents in an error message. Don't print it while testing.
- The old `cache/ext_generic_startup__action=getDataPayload.json` is no longer read. Don't delete it: Neil can.
- #36 (show saved data sooner) is separate.
- Nothing in the code, tests, README or commit message may mention this plan. `#37` is fine.

## Verification

### Automated

`npm test` passes.

### Browser tests, run by the implementing session

If port 3000 is in use, ask the user to stop that server. Don't stop it yourself. Stop only servers you started. If the plain address has no session to show, add a `?now=` date that has one.

1. **Normal load.** Run `node app.js` and open `http://localhost:3000/`. The programme shows with the right group and section names in the header, and there is **no gold bar**. If there is a bar, find out from the server log which request failed and report it.
2. **What was saved.** `cache/oauth_resource.json` has only `id`, `groupName` and `sectionName` for each section. Check the field names without printing the values.
3. **Names unavailable.** Stop the server. Move `cache/oauth_resource.json` to your scratch directory. Save this there as `block-names.mjs`, **not in the repo**:
   ```js
   import https from 'node:https';
   const request = https.request;
   https.request = (url, ...args) =>
       request(String(url).includes('/oauth/resource') ? 'https://127.0.0.1:1/' : url, ...args);
   ```
   Start the server with `node --import file:///<path to>/block-names.mjs app.js` and reload. The programme and events show, the section name is blank, the group name reads like "1st Worcester Scout Group", and there is no gold bar. Take a screenshot and check that the header still looks tidy.
4. **Saved names.** Stop the server and move `oauth_resource.json` back. Make only that file 3 hours old, in PowerShell from the repo root: `(Get-Item cache\oauth_resource.json).LastWriteTime = (Get-Date).AddHours(-3)`. Start the server with `block-names.mjs` again and reload. The right names show, with no gold bar.
5. **Developer page.** `http://localhost:3000/dev.html` opens with no "Load Startup Info" button, and "Load Terms" still works.

Stop the server you started when finished.

### Commit and deployment

Report the results, then stop for Neil's manual check. Commit only when Neil says to, using the **git-commit** skill.

On the Pi, by a person: push first, then run `scripts/update.sh` and reload the kiosk page. The board should show the right names with no warning bar. Then close #37. Don't clear the Pi's cache before this update. Afterwards it is safe, and clearing it also removes the old startup file.
