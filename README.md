# ChromaSheet

Turn a photo into a **translucent CMYBW** (cyan, magenta, yellow, black, white) filament stack for multi-color 3D printing. Preview the expected mix or slide through each layer, then download a **color-named 3MF** for Bambu Studio, Orca Slicer, or PrusaSlicer.

Images are processed **on your computer** — they are not uploaded to a server.

---

## For most people (easiest)

### Desktop app (recommended)

Download the build for your computer and double-click it. ChromaSheet opens in its **own app window** (no browser tabs or address bar).

Current release: **v0.1.3** — Windows, Mac, and Linux desktop builds share this same version number.

| System | File |
|--------|------|
| Windows | `ChromaSheet-0.1.3-windows-portable.exe` |
| Mac | `ChromaSheet-0.1.3-mac.zip` → open `ChromaSheet.app` |
| Linux | `ChromaSheet-0.1.3-linux.AppImage` |

1. Upload a photo (or use the calibration wheel).
2. Adjust size / settings, press **Calculate**, then **Download 3MF**.
3. Open that file in **Bambu Studio**, **Orca Slicer**, or **PrusaSlicer**.

See **INSTALL.txt** for SmartScreen / first-open tips.

### Browser offline zip (optional fallback)

If you prefer a zip that opens in Chrome/Edge/Safari:

1. Unzip **ChromaSheet-Offline.zip**.
2. **Windows:** double-click `Start-Windows.bat`  
   **Mac:** double-click `Start-Mac.command`
3. Your browser opens http://127.0.0.1:4521/ — leave the starter window open while you use it.

### If colors did not assign automatically in your slicer

The 3MF objects are named **White**, **Black**, **Yellow**, **Magenta**, and **Cyan** (that order):

1. In the slicer object list, click **White** → set filament to your white spool.
2. Repeat for Black, Yellow, Magenta, and Cyan (at most five times).

---

## What the print looks like

- Thin sheet matching your photo’s aspect ratio
- Color mix layers (default **10**; choose 1–40). The solver picks any CMYBW counts that best match each pixel. White **can mix** in those layers.
- **2 white backing layers on top** — still in Layer slide / 3MF; **ignored in Expected output**
- Thin **black frame** that extrudes outward from the photo (default **3 mm**), with a soft **outer corner radius** (default **2 mm**) cut into the frame silhouette
- Default **layer height** 0.12 mm (total thickness = layers × height)
- One color cell per image pixel when the print can resolve it (smallest cell **0.3×0.3 mm**, Arachne-friendly for a 0.4 mm nozzle); physical pixel size = print size ÷ pixel count. Longest edge up to **400 mm**
- Photos denser than 0.3 mm at your print size are sampled only down to that printable density. After solving, islands smaller than that feature size are merged into neighboring filaments so the slicer is not flooded with single-cell dots
- A finer **0.2 mm** floor is reserved in code for a future 0.2 mm nozzle workflow (no UI toggle)
- Settings profiles download as `.chromasheet.json` cards. Uploading a profile sets its name from the **file name**. In the desktop/portable app, the last loaded profile is written into local app data and restored on the next launch (not browser storage alone).
- Press **Calculate** after changing settings (does not auto-run on every edit)
- **Calibration mode** to tune corrected filament colors against a test print

---

## For developers

```bash
npm install
npm run dev          # Vite at http://127.0.0.1:4521
npm run app          # Build UI + open the desktop app window
```

```bash
npm run build              # outputs dist/
npm run package            # browser offline zips → release/
npm run package:desktop    # Electron app for this OS → release/
npm run package:win        # Windows portable .exe
npm run package:mac        # Mac .app zip (run on macOS)
npm run package:linux      # Linux AppImage
npm run package:all        # offline zips + desktop build
```

Stack: Vite, React, TypeScript, Tailwind, Electron. Color solving runs in a Web Worker. Preview is 2D (expected mix or per-layer slide).
