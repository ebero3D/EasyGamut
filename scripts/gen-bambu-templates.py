"""
Regenerate src/lib/export/bambuTemplates.json from an installed Bambu Studio.

Each printer's system presets (machine + 0.12 mm process + Bambu PLA Basic)
are flattened through their `inherits` chain, then Bambu Studio's CLI builds
a real 5-filament project so the embedded project_settings are complete and
match the system preset names exactly (no "customized preset" prompts).

Run: python scripts/gen-bambu-templates.py
"""
import json
import os
import subprocess
import tempfile
import zipfile

BAMBU = r"C:\Program Files\Bambu Studio"
BBL = os.path.join(BAMBU, "resources", "profiles", "BBL")
EXE = os.path.join(BAMBU, "bambu-studio.exe")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_JSON = os.path.join(ROOT, "src", "lib", "export", "bambuTemplates.json")
FILAMENTS = 5

# id, label, machine preset, process preset, filament preset
PRINTERS = [
    ("x1c", "X1 Carbon", "Bambu Lab X1 Carbon 0.4 nozzle", "0.12mm Fine @BBL X1C", "Bambu PLA Basic @BBL X1C"),
    ("x1", "X1", "Bambu Lab X1 0.4 nozzle", "0.12mm Fine @BBL X1C", "Bambu PLA Basic @BBL X1"),
    ("x1e", "X1E", "Bambu Lab X1E 0.4 nozzle", "0.12mm Fine @BBL X1C", "Bambu PLA Basic @BBL X1C"),
    ("p1s", "P1S", "Bambu Lab P1S 0.4 nozzle", "0.12mm Fine @BBL X1C", "Bambu PLA Basic @BBL P1S 0.4 nozzle"),
    ("p1p", "P1P", "Bambu Lab P1P 0.4 nozzle", "0.12mm Fine @BBL P1P", "Bambu PLA Basic @BBL X1C"),
    ("p2s", "P2S", "Bambu Lab P2S 0.4 nozzle", "0.12mm High Quality @BBL P2S", "Bambu PLA Basic @BBL P2S"),
    ("a1", "A1", "Bambu Lab A1 0.4 nozzle", "0.12mm Fine @BBL A1", "Bambu PLA Basic @BBL A1"),
    ("a1m", "A1 mini", "Bambu Lab A1 mini 0.4 nozzle", "0.12mm Fine @BBL A1M", "Bambu PLA Basic @BBL A1M"),
    ("h2d", "H2D", "Bambu Lab H2D 0.4 nozzle", "0.12mm Fine @BBL H2D", "Bambu PLA Basic @BBL H2D"),
    ("h2s", "H2S", "Bambu Lab H2S 0.4 nozzle", "0.12mm High Quality @BBL H2S", "Bambu PLA Basic @BBL H2S"),
    ("h3c", "H3C", "Bambu Lab H3C 0.4 nozzle", "0.12mm High Quality @BBL H3C", "Bambu PLA Basic @BBL H3C"),
    ("p3c", "P3C", "Bambu Lab P3C 0.4 nozzle", "0.12mm High Quality @BBL P3C", "Bambu PLA Basic @BBL P3C"),
]

CUBE = """solid c
facet normal 0 0 -1
outer loop
vertex 0 0 0
vertex 10 10 0
vertex 10 0 0
endloop
endfacet
facet normal 0 0 -1
outer loop
vertex 0 0 0
vertex 0 10 0
vertex 10 10 0
endloop
endfacet
facet normal 0 0 1
outer loop
vertex 0 0 1
vertex 10 0 1
vertex 10 10 1
endloop
endfacet
facet normal 0 0 1
outer loop
vertex 0 0 1
vertex 10 10 1
vertex 0 10 1
endloop
endfacet
endsolid c
"""


def load_index():
    index = {}
    for kind in ("machine", "process", "filament"):
        folder = os.path.join(BBL, kind)
        for fn in os.listdir(folder):
            if not fn.endswith(".json"):
                continue
            try:
                d = json.load(open(os.path.join(folder, fn), encoding="utf-8"))
            except (OSError, ValueError):
                continue
            if "name" in d:
                index[(kind, d["name"])] = d
    return index


def flatten(index, kind, name):
    d = index[(kind, name)]
    parent = d.get("inherits")
    out = dict(flatten(index, kind, parent)) if parent else {}
    out.update(d)
    out.pop("inherits", None)
    return out


def complete(cfg):
    """Fix the per-filament project arrays the CLI leaves at length 1."""
    for k, v in list(cfg.items()):
        if k.startswith("filament") and isinstance(v, list) and len(v) == 1:
            cfg[k] = v * FILAMENTS
    cfg["default_filament_colour"] = [""] * FILAMENTS
    extruders = len(cfg.get("nozzle_diameter", ["0.4"]))
    one = ["0" if r == c else "280" for r in range(FILAMENTS) for c in range(FILAMENTS)]
    cfg["flush_volumes_matrix"] = one * extruders
    cfg["flush_volumes_vector"] = ["140"] * (2 * FILAMENTS)
    cfg["flush_multiplier"] = ["1"] * extruders
    return cfg


def main():
    index = load_index()
    work = tempfile.mkdtemp(prefix="eg-bambu-")
    stl = os.path.join(work, "cube.stl")
    open(stl, "w").write(CUBE)

    full = {}
    labels = {}
    for pid, label, m, p, f in PRINTERS:
        paths = []
        for kind, name in (("machine", m), ("process", p), ("filament", f)):
            path = os.path.join(work, f"{pid}_{kind}.json")
            json.dump(flatten(index, kind, name), open(path, "w", encoding="utf-8"))
            paths.append(path)
        out = f"{pid}.3mf"
        subprocess.run(
            [EXE, "--load-settings", f"{paths[0]};{paths[1]}",
             "--load-filaments", ";".join([paths[2]] * FILAMENTS),
             "--export-3mf", out, "--outputdir", work, stl],
            capture_output=True, timeout=180, check=False,
        )
        cfg = json.loads(
            zipfile.ZipFile(os.path.join(work, out)).read("Metadata/project_settings.config")
        )
        full[pid] = complete(cfg)
        labels[pid] = label
        print(pid, len(cfg), cfg["printer_settings_id"], cfg["printable_area"])

    base_id = PRINTERS[0][0]
    base = full[base_id]
    printers = []
    for pid, label, *_ in PRINTERS:
        cfg = full[pid]
        diff = {k: v for k, v in cfg.items() if base.get(k) != v}
        removed = [k for k in base if k not in cfg]
        printers.append({"id": pid, "label": label, "diff": diff, "removed": removed})

    data = {"version": base.get("version"), "base": base, "printers": printers}
    with open(OUT_JSON, "w", encoding="utf-8") as fh:
        json.dump(data, fh, separators=(",", ":"))
    print("wrote", OUT_JSON, os.path.getsize(OUT_JSON), "bytes")


if __name__ == "__main__":
    main()
