# ChromaSheet

Turn a photo into a **translucent CMYBW** (cyan, magenta, yellow, black, white) filament stack for multi-color 3D printing. Preview the expected mix or slide through each layer in your browser, then download a **color-named 3MF** for Bambu Studio, Orca Slicer, or PrusaSlicer.

Images are processed **on your computer** in the browser — they are not uploaded to a server.

---

## For most people (easiest)

### Option A — Open a website link

1. Open the ChromaSheet link you were given in **Chrome**, **Edge**, or **Safari**.
2. Click **Upload PNG, JPG, or WebP** and choose a photo.
3. Optionally adjust size, nozzle size, thickness, or filament colors.
4. Click **Download 3MF**.
5. Open that file in **Bambu Studio**, **Orca Slicer**, or **PrusaSlicer**.
6. Slice and print.

Bookmark the page like any other website. No install required.

### Option B — Offline folder

1. Unzip the ChromaSheet folder to your Desktop (or anywhere you like).
2. **Windows:** double-click `Start-Windows.bat`.
3. **Mac:** double-click `Start-Mac.command` (the first time, macOS may ask you to allow it).
4. Your browser opens the app — then follow the same steps as Option A.

> Offline mode needs a one-time build (`dist/` folder). If the starter says the app is not built yet, ask the person who shared ChromaSheet to run the developer build step below.

### If colors did not assign automatically in your slicer

The 3MF objects are named **Cyan**, **Magenta**, **Yellow**, **Black**, and **White**:

1. In the slicer object list, click **Cyan** → set filament to your cyan spool.
2. Repeat for Magenta, Yellow, Black, and White (at most five times).

---

## What the print looks like

- Thin sheet matching your photo’s aspect ratio
- Color mix layers (default **2 repeats** of a 5-layer CMYBW pattern = 10 mix layers; choose 1–6 repeats). White **can mix** in those layers.
- **2 white backing layers on top** — still in Layer slide / 3MF; **ignored in Expected output**
- Thin **black border** with rounded corners
- Default **layer height** 0.12 mm (total thickness = layers × height)
- Settings (filaments, transmission, print options) are **saved in this browser** for next time
- Press **Calculate** after changing settings (does not auto-run on every edit)

---

## For developers

```bash
npm install
npm run dev
```

Open [http://127.0.0.1:4521](http://127.0.0.1:4521).

```bash
npm run build    # outputs dist/ for offline start scripts
npm run preview  # serve the production build
```

Stack: Vite, React, TypeScript, Tailwind. Color solving runs in a Web Worker. Preview is 2D (expected mix or per-layer slide).
