# ChromaSheet

Turn a photo into a **translucent CMYBW** (cyan, magenta, yellow, black, white) filament stack for multi-color 3D printing. Preview the expected mix or slide through each layer in your browser, then download a **color-named 3MF** for Bambu Studio, Orca Slicer, or PrusaSlicer.

Images are processed **on your computer** in the browser — they are not uploaded to a server.

---

## For most people (easiest)

### Option A — Offline zip (Windows or Mac)

1. Download **ChromaSheet-Offline.zip** (or the Windows / Mac zip).
2. Unzip it to your Desktop (or anywhere you like).
3. Open **INSTALL.txt** in that folder if you want the long version.
4. **Windows:** double-click `Start-Windows.bat`  
   **Mac:** double-click `Start-Mac.command` (first time: right-click → Open).
5. Your browser opens ChromaSheet at http://127.0.0.1:4521/
6. Leave the starter window open while you use the app.

No Node install is required. Windows uses built-in PowerShell; Mac uses Python 3.

To rebuild the zips after code changes: `npm run package` → files appear in `release/`.

### Option B — Open a website link

1. Open the ChromaSheet link you were given in **Chrome**, **Edge**, or **Safari**.
2. Click **Upload PNG, JPG, or WebP** and choose a photo.
3. Adjust size / settings, press **Calculate**, then **Download 3MF**.
4. Open that file in **Bambu Studio**, **Orca Slicer**, or **PrusaSlicer**.

Bookmark the page like any other website.

### If colors did not assign automatically in your slicer

The 3MF objects are named **Cyan**, **Magenta**, **Yellow**, **Black**, and **White**:

1. In the slicer object list, click **Cyan** → set filament to your cyan spool.
2. Repeat for Magenta, Yellow, Black, and White (at most five times).

---

## What the print looks like

- Thin sheet matching your photo’s aspect ratio
- Color mix layers (default **10**; choose 1–40). The solver picks any CMYBW counts that best match each pixel. White **can mix** in those layers.
- **2 white backing layers on top** — still in Layer slide / 3MF; **ignored in Expected output**
- Thin **black border** with rounded corners
- Default **layer height** 0.12 mm (total thickness = layers × height)
- One color cell per image pixel when the print can resolve it (smallest cell **0.3×0.3 mm**, Arachne-friendly for a 0.4 mm nozzle); physical pixel size = print size ÷ pixel count. Longest edge up to **400 mm**
- Photos denser than 0.3 mm at your print size are sampled only down to that printable density. After solving, islands smaller than that feature size are merged into neighboring filaments so the slicer is not flooded with single-cell dots
- A finer **0.2 mm** floor is reserved in code for a future 0.2 mm nozzle workflow (no UI toggle)
- Settings profiles download as `.chromasheet.json` cards you can upload later (version your calibrations)
- Press **Calculate** after changing settings (does not auto-run on every edit)
- **Calibration mode** to tune corrected filament colors against a test print

---

## For developers

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4521](http://127.0.0.1:4521).

```bash
npm run build      # outputs dist/
npm run preview    # serve the production build
npm run package    # build + zip portable Windows/Mac packages into release/
```

Stack: Vite, React, TypeScript, Tailwind. Color solving runs in a Web Worker using a count-combo palette (typically under a second even on large images). Preview is 2D (expected mix or per-layer slide).
