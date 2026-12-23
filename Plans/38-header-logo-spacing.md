# Even spacing around the logos (#38)

## Goal

The logos in the board's header look uneven. The section logo files have different amounts of empty space inside them, and the Scouts organisation logo gets padding in CSS to compensate. Trim the files so each image is only the logo, then set size and spacing once in CSS.

## Steps

### 1. Trim the five section logos

Crop each file in `public/images/sections/` to its visible area, keeping the filename. Don't resize or recolour anything. `public/images/scouts-logo.png` (422x119) is already trimmed, so leave it alone.

| File | Now | Crop x, y | Crop size |
|---|---|---|---|
| `beavers.png` | 455x119 | 17, 1 | 410x115 |
| `cubs.png` | 500x187 | 50, 13 | 400x154 |
| `earlyyears.png` | 506x128 | 11, 10 | 476x109 |
| `explorers.png` | 500x128 | 30, 39 | 440x48 |
| `scouts.png` | 500x128 | 35, 24 | 430x79 |

These boxes include every pixel with any opacity (alpha of 1 or more).

Use a throwaway PowerShell 7 script, saved in the scratchpad and not in the repo. `System.Drawing` comes with Windows, so nothing needs installing:

```powershell
param([string]$Dir)
Add-Type -AssemblyName System.Drawing
$crops = @{
    'beavers.png'    = 17, 1, 410, 115
    'cubs.png'       = 50, 13, 400, 154
    'earlyyears.png' = 11, 10, 476, 109
    'explorers.png'  = 30, 39, 440, 48
    'scouts.png'     = 35, 24, 430, 79
}
foreach ($name in $crops.Keys) {
    $path = Join-Path $Dir $name
    $x, $y, $w, $h = $crops[$name]
    $source = [System.Drawing.Bitmap]::new($path)
    if ($source.Width -eq $w) { $source.Dispose(); continue }   # already trimmed
    $crop = $source.Clone([System.Drawing.Rectangle]::new($x, $y, $w, $h), [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $source.Dispose()   # releases the lock on the file
    $crop.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $crop.Dispose()
}
```

Pass the full path to `public\images\sections` as `-Dir`. Write the test in step 3 and see it fail before running this.

### 2. CSS in `public/index.html`

Replace lines 108-115 (the `img.sectionLogo` rule, the "This logo has no margin" comment and the `scouts-logo.png` padding rule) with:

```css
        /* The logo files have no space around the logo, so all the spacing is set here.
           The widest logos reach the maximum width first, and are centred in the height. */
        img.sectionLogo {
            height: 5rem;
            max-width: 20.625rem;
            margin: 0.5rem 1rem;
            object-fit: contain;
        }
```

Replace the `.section-strip img` rule (lines 123-125) with:

```css
        .section-strip img {
            height: 2rem;
            max-width: 8.625rem;
            object-fit: contain;
        }
```

No HTML or JavaScript changes.

Expected sizes in px, with the default 16px root font:

| Logo | Header now (visible) | Header after | Strip now (visible) | Strip after |
|---|---|---|---|---|
| Beavers | 331x93 | 285x80 | 138x39 | 114x32 |
| Squirrels | 357x82 | 330x76 | 149x34 | 138x32 |
| Cubs | 205x79 | 208x80 | 86x33 | 83x32 |
| Scouts section | 323x59 | 330x61 | 134x25 | 138x25 |
| Explorers | 330x36 | 330x36 | 138x15 | 138x15 |
| Scouts organisation | 227x64 | 284x80 | not used | not used |

The header stays 96px high: 80 plus two 8px margins.

### 3. Test: `tests/logoImages.test.js`

Add a test for each `.png` in `public/images/sections/` plus `public/images/scouts-logo.png`, named like `beavers.png has no empty space around the logo`. List the folder rather than naming the files, so a logo added later is covered. Assert that the first and last rows and the first and last columns each contain at least one pixel with alpha above 0.

The test needs to read PNG pixels. Don't add a package. Put this in `tests/support/pngAlpha.js` (it uses only Node's `fs` and `zlib`):

```js
import fs from 'node:fs';
import zlib from 'node:zlib';

const SIGNATURE_LENGTH = 8;
const BYTES_PER_PIXEL = 4;

// The size and opacity of an 8-bit RGBA PNG, the format of all the logos
export function readAlpha(file) {
    const png = fs.readFileSync(file);
    const chunks = [];
    for (let at = SIGNATURE_LENGTH; at < png.length;) {
        const length = png.readUInt32BE(at);
        chunks.push({ type: png.toString('latin1', at + 4, at + 8), data: png.subarray(at + 8, at + 8 + length) });
        at += length + 12;
    }

    const header = chunks.find(({ type }) => type === 'IHDR').data;
    const width = header.readUInt32BE(0);
    const height = header.readUInt32BE(4);
    if (header[8] !== 8 || header[9] !== 6 || header[12] !== 0) {
        throw new Error(`${file} must be a non-interlaced PNG with 8-bit RGBA colour`);
    }

    const raw = zlib.inflateSync(Buffer.concat(chunks.filter(({ type }) => type === 'IDAT').map(({ data }) => data)));
    const stride = width * BYTES_PER_PIXEL;
    const pixels = Buffer.alloc(stride * height);

    // Each row starts with a byte saying how its values were predicted from their neighbours
    for (let y = 0; y < height; y++) {
        const rowStart = y * (stride + 1);
        const filter = raw[rowStart];
        for (let x = 0; x < stride; x++) {
            const left = x >= BYTES_PER_PIXEL ? pixels[y * stride + x - BYTES_PER_PIXEL] : 0;
            const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
            const upLeft = x >= BYTES_PER_PIXEL && y > 0 ? pixels[(y - 1) * stride + x - BYTES_PER_PIXEL] : 0;
            const predicted = [0, left, up, (left + up) >> 1, paeth(left, up, upLeft)][filter];
            pixels[y * stride + x] = raw[rowStart + 1 + x] + predicted;   // wraps at 256
        }
    }

    return { width, height, alphaAt: (x, y) => pixels[y * stride + x * BYTES_PER_PIXEL + 3] };
}

function paeth(left, up, upLeft) {
    const estimate = left + up - upLeft;
    const [a, b, c] = [left, up, upLeft].map(value => Math.abs(estimate - value));
    if (a <= b && a <= c) return left;
    return b <= c ? up : upLeft;
}
```

This code hasn't been run. Check it against the files before trimming: the five section logos must fail and `scouts-logo.png` must pass. If anything else happens, the reader is wrong, not the measurements in step 1.

### 4. Don't repeat the section type beside its logo

Added after the user checked steps 1 to 3. With two sessions showing, the Explorers card strip reads "EXPLORERS Explorers", because that section's name is the same as its type. Hide the name in the strip when the two match, ignoring case.

`public/SectionViewModel.js`: add this at the end of the constructor:

```js
        // The logo already shows the section type, so a name that only repeats it isn't needed
        this.nameBesideLogo = ko.computed(() => {
            const name = this.sectionName() ?? '';
            const type = this.sectionType() ?? '';
            return name.trim().toLowerCase() === type.trim().toLowerCase() ? '' : name;
        });
```

`public/index.html`:

- In the card strip, change the name's `<span class="fs-4 fw-bold">` binding from `text: sectionName` to `text: nameBesideLogo, visible: nameBesideLogo`.
- Add `margin: 0.125rem 0;` to `.section-strip img`. The name's line is 36px high and the logo 32px, so without this a strip with no name would be 4px shorter than the one beside it.

Tests, in `tests/noticeboardStartup.test.js`, next to "two sessions at once are both shown, each with its section". Set the name through `loadTwo`'s `setupPage`, by changing `page.section.sectionName` (its type is `cubs`), and check `cardsOf(page)[0].section().nameBesideLogo()`:

- `CUBS` gives `''`.
- `PANTHER PACK` gives `Panther Pack`.

The existing assertions on `sectionName()` stay as they are: that value doesn't change.

## Decisions

- **The name is hidden only in the card strips (step 4).** The user asked for the card header. The main header shows the name on the far side of the board, under the group name, so it stays there.
- **The rule compares the section's name with its type, not with the logo's wording.** That is what the user asked for. The saved sections have the names Redwood Colony, Panther Pack, Tiger Pack, Navajo Troop, Acorn Drey and Explorers, so only Explorers is affected today.
- **Step 4 goes in the same commit as the rest.** It changes the same strip, and the user is checking them together.

The user saw a browser preview of steps 1 and 2 (Explorers and Scouts sessions side by side, 1536px wide) and approved that look, so keep these sizes. The preview measured the header at 96px high, the Scouts organisation logo at 284x80 and both strip images at 138x32.

- **Trim the files rather than compensate in CSS.** Per-logo CSS rules are what caused the mismatch. The issue suggests trimming too.
- **0.5rem of space above and below, not 1rem.** 1rem would leave the logos 64px high, smaller than most are today. The user's complaint was that the logo doesn't fill the header.
- **20.625rem (330px) maximum width in the header.** This keeps Explorers exactly the size it is today, which the user confirmed is right. A 440px maximum was rejected because it made Explorers bigger.
- **Wide logos don't fill the height.** Explorers is one line of lettering, over nine times as wide as it is high. Explorers (36px), the Scouts section (61px) and Squirrels (76px) reach the maximum width first and are centred, with equal space above and below. That is expected, not a bug.
- **2rem logos in the card strip, down from 2.5rem.** With the empty space gone, 2.5rem would enlarge the logos and crowd the section name on a 1280px screen. The 8.625rem (138px) maximum keeps Explorers the size it is today there too.
- **`object-fit: contain` with a fixed height**, rather than `max-height` with automatic sizes. The header stays the same height for every logo, and the logo is never stretched.
- **A small PNG reader in the tests, rather than an image package.** It is only needed for this check.

## Gotchas

- Put the spacing on the image, not on `.header-section`. The header is empty until the first load and when there's no session, and padding on it would show as a thin teal bar.
- Use margin, not padding. Bootstrap sets `box-sizing: border-box`, so padding makes the logo smaller. That is the cause of the Scouts logo problem.
- `.container-fluid` has 8rem of top padding to clear the fixed header. The header stays 96px high, so leave that alone.
- The logos are white on transparent, so they look blank in most image viewers. View them on the board or another dark background.
- The filename for Squirrels is `earlyyears.png`, which is what OSM calls the section. Don't rename it.

## Verification

1. `npm test`: everything passes (229 tests before this change, plus six for the logos and two for step 4).
2. `git status` shows only the five section logos, `public/index.html`, `public/SectionViewModel.js`, `tests/noticeboardStartup.test.js`, the two new test files and `Plans/`.
3. Start the app and check at 1920x1080 and 1280x720:
   - `/?now=2026-09-08T17:30`: one session, with a section logo in the header.
   - `/?now=2026-09-08T18:10`: two sessions, with the Scouts organisation logo in the header and section logos in the card strips.
   - `/?now=2026-09-16T19:30`: an Explorers session. The lettering should be the same size as before the change, 330x36.
4. To see the other logos, run this in the browser console, with each filename in turn. Use `.section-strip img` for the strips:

   ```js
   document.querySelector('img.sectionLogo').src = '/images/sections/explorers.png'
   ```

   For each logo, check the size against the table in step 2, that it isn't stretched or cut off, that the header is 96px high, and that the group and section names still fit.
   For step 4, no saved session overlaps with Explorers. Open `/?now=2026-09-16T19:30` and run this in the console to move a Scouts session to the same time, in that tab only:

   ```js
   const realFetch = window.fetch.bind(window);
   window.fetch = async (url, options) => {
       const response = await realFetch(url, options);
       if (!String(url).includes('/api/evenings')) return response;
       const evenings = await response.json();
       const explorers = evenings.find(x => x.sectionId == '59369' && x.startDateTime.startsWith('2026-09-16'));
       const scouts = evenings.find(x => x.sectionId == '8757');
       scouts.startDateTime = explorers.startDateTime;
       scouts.endDateTime = explorers.endDateTime;
       return new Response(JSON.stringify(evenings), { status: response.status, headers: response.headers });
   };
   document.getElementById('page-timestamp').click();
   ```

   The Explorers strip has only the logo, the Scouts strip has its logo and "Navajo Troop", and both strips are the same height.
5. Ask the user to check the look before committing.
6. After release, someone at the Pi needs to run `scripts/update.sh`, reload the kiosk page (the script doesn't do that) and check the header. Then #38 can be closed.
