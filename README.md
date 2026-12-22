# EasyGamut

**Vibe-coded by a Mechanical Engineer, not a Software Engineer. It works, and frankly, I'm just as surprised as you are.**

Turn a photo into a **translucent CMYBW** (cyan, magenta, yellow, black, white) filament stack for multi-color 3D printing. Preview the expected mix or slide through each layer, then download a **color-named 3MF** for Bambu Studio, Orca Slicer, or PrusaSlicer.

**Use it free in your browser:** [https://ebero3d.github.io/EasyGamut/](https://ebero3d.github.io/EasyGamut/)

Images are processed **100% in your browser on your device** — they are never uploaded to a server.

---

## Quick start (Web — free, no install)

1. Open [https://ebero3d.github.io/EasyGamut/](https://ebero3d.github.io/EasyGamut/).
2. Create or load a filament profile, then upload a photo (or load the calibration wheel).
3. Adjust size / settings, press **Calculate**, then **Download 3MF**.
4. Open that file in **Bambu Studio**, **Orca Slicer**, or **PrusaSlicer**.

### Optional desktop & offline builds

If you prefer a standalone window without browser tabs, you can build or download the optional desktop wrapper (`npm run package:win`, `npm run package:mac`, `npm run package:linux`) or offline zip (`npm run package`). See **INSTALL.txt** for SmartScreen / first-open tips.

### If colors did not assign automatically in your slicer

The 3MF objects are named **White**, **Black**, **Yellow**, **Magenta**, and **Cyan** (that order):

1. In the slicer object list, click **White** → set filament to your white spool.
2. Repeat for Black, Yellow, Magenta, and Cyan (at most five times).

---

## Support EasyGamut

EasyGamut is free to use. If it helps you, you can [buy me a coffee](https://buymeacoffee.com/ebero).

Have an idea or found a bug? Use **Suggest a feature** in the app header or footer. Suggestions are delivered by [Web3Forms](https://web3forms.com/) (access key in `src/lib/links.ts`) with spam filtering (hidden honeypot field, minimum time on the form, and a per-browser cooldown of one per 10 minutes and three per day).

---

## What the print looks like

- Thin sheet matching your photo’s aspect ratio
- Color mix layers (default **10**; choose 1–40). The solver picks any CMYBW counts that best match each pixel. White **can mix** in those layers.
- **Back panel** on top of the mix: choose **black or white**, and set an **exact layer count** (default **1**). Still in Layer slide / 3MF; **ignored in Expected output**
- Thin **black frame** that extrudes outward from the photo (default **3 mm**), with a soft **outer corner radius** (default **2 mm**) cut into the frame silhouette
- Default **layer height** 0.12 mm (total thickness = layers × height)
- One color cell per image pixel when the print can resolve it; physical pixel size = print size ÷ pixel count. Longest edge up to **400 mm**
- **Smallest color piece** (default **0.3 mm**, adjustable 0.2–2 mm under Controls): floors how finely the photo is sampled and merges islands at or below that size into neighbors so the slicer is not flooded with single-cell dots
- **Max colors / vectorize** (default **0** = pixel mode): posterizes to N colors, merges solid regions (no dither), then meshes on a finer grid with optional edge smoothing so stairs soften without overlapping filament volumes.
- **Print brightness** (default **0**): lifts photo targets toward white before solving (0–40%). Use when prints look darker than Expected — common with a **black back panel**, which is ignored in the Expected preview but absorbs a lot of light in the real print. Try 15–30, or switch the back panel to white.
- **Filament transmission**: opaque black (low value) darkens more per layer; opaque white lightens more. Setting white to “clear” does **not** make the solver use more white.
- Settings profiles download as `.easygamut.json` cards. Uploading a profile sets its name from the **file name** and remembers it in your browser (or local app data in the desktop build).
- Press **Calculate** after changing settings (does not auto-run on every edit)
- **Calibration mode** to tune corrected filament colors against a test print

---

## For developers

```bash
npm install
npm run dev          # Vite at http://127.0.0.1:4521
npm run build        # outputs dist/ (deployed by GitHub Pages)
npm run preview      # preview built dist/ locally
```

Optional desktop / offline packaging:

```bash
npm run app                # Build UI + open the Electron desktop window
npm run package            # browser offline zips → release/
npm run package:desktop    # Electron app for this OS → release/
npm run package:win        # Windows portable .exe
npm run package:mac        # Mac .app zip (run on macOS)
npm run package:linux      # Linux AppImage
```

Stack: Vite, React, TypeScript, Tailwind, Web Workers (optional Electron wrapper). Color solving and 3MF export run entirely in the browser via Web Workers.
