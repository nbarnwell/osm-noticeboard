# Upload background photos from the diagnostics page (GitHub #26)

## Goal

Adding a background photo means copying files onto the Pi by USB stick or `scp`. Let someone signed in to `/diag.html` choose photos on a phone or computer and upload them to `BACKGROUND_IMAGES_DIR`, seeing whether each one worked and why if it didn't. The issue calls the page "the setup page"; it is `/diag.html`.

## Before starting

- Get the user's explicit go-ahead for this plan.
- `git status` should show nothing except files under `Plans/`. If anything else has changed, stop and ask.
- If the code doesn't match this plan, stop and message the planning session rather than choosing another approach.
- No package may be added or changed.

## Steps

### 1. Saving photos: `backgrounds.js`

This file already owns the folder's contents and the supported formats, so the new code goes here. In `listBackgroundFiles`, check the extension before calling `statSync`, so a `.tmp` file renamed between `readdirSync` and `statSync` can't make `/api/background` fail:

```js
.filter(name => BACKGROUND_IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase())
    && fs.statSync(path.join(dir, name)).isFile())
```

Leave the other existing functions alone. Add `import { createHash, randomUUID } from 'crypto';` and:

```js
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
```

### 2. Routes: new `routes/backgroundUploads.js`

```js
import express from 'express';
import { asyncHandler } from '../asyncHandler.js';
import { getUploadProblem, saveBackground } from '../backgrounds.js';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function backgroundUploadRoutes({ backgroundImagesDir }) {
    const router = express.Router();

    router.get('/', (req, res) => {
        res.json({ problem: getUploadProblem(backgroundImagesDir), maxBytes: MAX_UPLOAD_BYTES });
    });

    // The body is one image file, not a form
    router.post('/',
        (req, res, next) => {
            const problem = getUploadProblem(backgroundImagesDir);
            next(problem ? { status: 409, message: problem } : undefined);
        },
        express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES, inflate: false }),
        asyncHandler(async (req, res) => {
            // Without a body, express.raw leaves something other than a Buffer here
            const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
            await saveBackground(backgroundImagesDir, bytes);
            res.status(201).json({ message: 'Photo added' });
        }));

    return router;
}
```

### 3. Wiring: `createApp.js`

- Import `backgroundUploadRoutes` next to the other route imports (line 12).
- Directly above line 48 (`app.use('/api/diagnostics', adminOnly, diagnosticsRoutes(...))`), add:

  ```js
  app.use('/api/diagnostics/backgrounds', adminOnly, backgroundUploadRoutes({ backgroundImagesDir }));
  ```

- Replace lines 26 to 33 so the folder is served even if it is created after the app starts. `express.static` accepts a missing folder and passes the request on:

  ```js
  if (backgroundImagesDir) {
      app.use('/images/backgrounds/external', express.static(backgroundImagesDir));
      if (fs.existsSync(backgroundImagesDir)) {
          console.log(`Serving custom backgrounds from ${backgroundImagesDir}`);
      } else {
          console.warn(`BACKGROUND_IMAGES_DIR is set to ${backgroundImagesDir} but that path does not exist`);
      }
  }
  ```

### 4. The page: `admin/diag.html`

Add this after the `#content` div (line 90). It must be outside `#content`, whose HTML is replaced on every refresh.

```html
<div class="status-box">
    <h2>Background photos</h2>
    <p>Photos added here are used instead of the standard background. The board picks one at random each time its page loads, so a new photo won't show straight away.</p>
    <p>Anyone on the network can see these photos.</p>
    <p id="uploadProblem" class="error" hidden></p>
    <div id="uploadControls" hidden>
        <label for="photos" class="label">Add photos:</label>
        <input type="file" id="photos" multiple accept="image/jpeg,image/png,image/webp,image/gif">
        <p id="uploadProgress" role="status"></p>
        <ul id="uploadResults"></ul>
    </div>
</div>
```

Add to the script, and call `loadUploadStatus();` beside `loadDiagnostics();` at the end. Build every message with `textContent`, never `innerHTML`, because file names are untrusted.

```js
const longestPhotoEdge = 2560;
let maxUploadBytes;

function showUploadProblem(message) {
    const problem = document.getElementById('uploadProblem');
    problem.textContent = message;
    problem.hidden = false;
}

async function loadUploadStatus() {
    try {
        const response = await fetch('/api/diagnostics/backgrounds');
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

        const status = await response.json();
        if (status.problem) return showUploadProblem(status.problem);

        maxUploadBytes = status.maxBytes;
        document.getElementById('uploadControls').hidden = false;
    } catch (error) {
        showUploadProblem(`Couldn't check whether photos can be added: ${error.message}`);
    }
}

// Redrawing a photo makes it quicker to upload and show, and removes details
// stored in it, such as where it was taken
async function preparePhoto(file) {
    if (file.type === 'image/gif') return file; // Redrawing would stop it moving

    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        try {
            await image.decode();
        } catch {
            throw new Error('this browser can\'t read it. Try a JPEG or PNG copy');
        }

        const scale = Math.min(1, longestPhotoEdge / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

        const context = canvas.getContext('2d');
        context.fillStyle = 'white'; // JPEG has no transparency, which would come out black
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
        if (!photo) throw new Error('this browser couldn\'t prepare it');
        return photo;
    } finally {
        URL.revokeObjectURL(url);
    }
}

async function uploadPhoto(file) {
    const photo = await preparePhoto(file);
    if (photo.size > maxUploadBytes) {
        throw new Error(`it is larger than ${Math.floor(maxUploadBytes / 1024 / 1024)} MB`);
    }

    let response;
    try {
        response = await fetch('/api/diagnostics/backgrounds', {
            method: 'POST',
            headers: { 'Content-Type': photo.type },
            body: photo
        });
    } catch {
        throw new Error('the noticeboard couldn\'t be reached');
    }

    if (response.ok) return;
    if (response.status === 401) throw new Error('you are no longer signed in. Reload this page');
    if (response.status >= 500) throw new Error('the noticeboard couldn\'t save it. The reason is in its log');
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error ?? `HTTP error ${response.status}`);
}

async function uploadPhotos(event) {
    const input = event.target;
    const files = [...input.files];
    if (files.length === 0) return;

    const progress = document.getElementById('uploadProgress');
    const results = document.getElementById('uploadResults');
    results.replaceChildren();
    input.disabled = true;

    let added = 0;
    // One at a time, so that several large photos don't fill the memory of a phone or the Pi
    for (const [index, file] of files.entries()) {
        progress.textContent = `Adding photo ${index + 1} of ${files.length}...`;
        const result = document.createElement('li');
        try {
            await uploadPhoto(file);
            added++;
            result.textContent = `${file.name}: added`;
        } catch (error) {
            result.textContent = `${file.name}: not added, ${error.message}`;
            result.style.color = '#dc3545';
        }
        results.append(result);
    }

    progress.textContent = `${added} of ${files.length} added.`;
    input.value = ''; // Lets the same photo be chosen again
    input.disabled = false;
}

document.getElementById('photos').addEventListener('change', uploadPhotos);
```

### 5. Tests

`tests/backgrounds.test.js`, using its `folder` helper:

| Case | Expected |
| --- | --- |
| `saveBackground` with the opening bytes of each of JPEG, PNG, GIF87a, GIF89a and WebP | One file, named `upload-<16 hex digits>` plus the right extension, with the same bytes; `getBackgroundCandidates` lists it |
| Text, an empty Buffer, `RIFF....WAVE`, and HEIC (`\0\0\0\x18ftypheic`) | Rejects with status 415; folder still empty |
| The same bytes twice | One file |
| Different bytes | Two files |
| Rename fails (mock `fs.promises.rename` to reject) | Rejects with that error; no `.tmp` file left |
| `getBackgroundCandidates` with a `.tmp` file that has gone by the time it is checked (mock `fs.statSync` to throw ENOENT for `.tmp` names) | Lists the other photos without throwing |
| `getUploadProblem`: undefined; a missing folder; a path to a file; a real folder | Names `BACKGROUND_IMAGES_DIR`; names the path; names the path; `null` |

`tests/createApp.test.js`, using `serve`, `folder` and `AUTH`, at `/api/diagnostics/backgrounds`:

| Case | Expected |
| --- | --- |
| GET and POST without credentials | 401; nothing saved |
| POST with credentials and `Origin: http://evil.example` | 403; nothing saved |
| GET with a folder | 200, `{ problem: null, maxBytes: 10485760 }` |
| GET with no folder set, and with a missing one | 200, `problem` is a string |
| POST with no folder set, and with a missing one | 409, and `error` holds the reason |
| POST a JPEG | 201; `/api/background` then returns its URL, and fetching that gives the same bytes with content type `image/jpeg` |
| POST text labelled `image/jpeg` | 415; nothing saved |
| POST with no body | 415 |
| POST 10 MB + 1 byte starting with the JPEG bytes | 413; nothing saved |
| Folder missing at startup, created afterwards, then POST a JPEG | 201, and the photo is served without a restart |

### 6. `README.md`

- **"The diagnostics page" (line 60):** say it can also add background photos.
- **After line 84,** add a `### Adding background photos` subsection:
  - Open the page on a phone or computer on the same network, sign in and choose the photos under **Background photos**. The new photos are used from the board's next page load, so reload the kiosk page or reboot the Pi to see them sooner.
  - `BACKGROUND_IMAGES_DIR` must be set and its folder must exist. Link to the first-time setup section.
  - Photos are shrunk to at most 2560 pixels and saved as JPEGs without the details stored in them, such as location. GIFs are saved unchanged, up to 10 MB.
  - Anyone on the network can see the photos, so only use ones you have permission to display.
  - To remove one, delete its file from the folder on the Pi. Uploaded files are named `upload-` and a code.
- **First-time setup (line 188):** before the USB steps, say the easiest way is now to upload from the diagnostics page once the noticeboard is running, and change "Easiest way" to "Alternative" for the USB stick.
- **Lines 199 to 203:** no change. Setting the variable still needs a restart.

### 7. Verify, then stop

Run the checks below, set the `Plans/WIP.md` entry to `Awaiting verification`, and ask the user to verify using the manual-testing skill. Commit only when the user says so, with the git-commit skill, referring to #26. Don't close the issue: it stays open until the Pi has been updated.

## Decisions

- **Send each photo as the raw request body, one request per photo.** A multipart form would need a new package such as `multer`. This also gives each photo its own result.
- **Shrink and redraw photos in the browser.** Not asked for in the issue. It removes the location stored in phone photos before they are shown on an open network, avoids the Pi decoding huge images, and lets browsers that can read HEIC (Safari) upload it as JPEG. Doing it on the server would need an image library. The user confirmed the 2560-pixel limit on every device, over uploading full size: the board's screen isn't 4K, and smaller photos are easier on the Pi.
- **HEIC is otherwise refused with a message.** `accept` leaves HEIC out on purpose: iPhones usually convert photos to JPEG when a page doesn't list HEIC.
- **The server still checks type and size,** because requests needn't come from the page. It checks only the opening bytes, not that the whole image decodes.
- **Name files after their contents, not the uploaded name.** Keeping cleaned-up names was rejected: it needs rules for clashes and odd characters.
- **409 when the folder isn't ready.** `handleError` hides the messages of 5xx errors.
- **Don't create the folder automatically.** A typing mistake or an unplugged drive in the setting would go unnoticed.
- **Under `/api/diagnostics`,** so it is behind `adminOnly` even if its own check were removed.
- **Plain functions in the existing structure.** No new layers.
- **Out of scope:** viewing and deleting photos (the issue's follow-up), reloading the board after an upload, and a limit on the number of photos.

## Gotchas

- `adminOnly` runs before the body is read, so someone without the password can't make the server buffer 10 MB. Keep that order.
- Too-large bodies reach `handleError` as 413 from `express.raw`, with the message "request entity too large". The page checks the size first, so people normally see its clearer message.
- Never test against the real `BACKGROUND_IMAGES_DIR` or use the page's other buttons during automated checks: they delete the real token, API state or cache.
- The browser code is inline and has no automated tests, so the browser checks below matter.
- Unvalidated: how iPhones convert HEIC, and the redraw in Safari. Test with a real phone if there is one.

## Verification

Run `npm test`: everything should pass.

Then start the app with throwaway `ADMIN_USERNAME` and `ADMIN_PASSWORD` values and `BACKGROUND_IMAGES_DIR` set to an empty temporary folder, in that shell only. If port 3000 is in use, ask the user rather than stopping the other process.

In a browser:

1. `/diag.html` shows **Background photos** with a file picker, and the rest of the page still works.
2. Choose a large JPEG, a PNG with transparency and a GIF together. Progress is shown, all three say "added", and the folder holds two `.jpg` files and one `.gif`. The JPEG is at most 2560 pixels on its longest edge.
3. A portrait phone photo is the right way up on the board.
4. Rename a text file to `.jpg` and upload it with a good photo. The text file says why it failed, and the good one is still added.
5. Upload the same photo again: no extra file appears.
6. Reload the board several times: the new photos appear.
7. Restart without `BACKGROUND_IMAGES_DIR`: the page explains the problem and shows no picker. Repeat with it set to a missing folder, then create the folder and reload the page: the picker appears without a restart.
8. From a phone on the same network, upload a photo, ideally from an iPhone.
