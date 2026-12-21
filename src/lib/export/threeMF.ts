import JSZip from 'jszip'
import type { FilamentId, FilamentProfile } from '../color/filaments'
import type { TriMesh } from '../geometry/sheet'
import bambuTemplates from './bambuTemplates.json'
import {
  FILAMENT_SLOTS,
  filamentSlot,
  type ExportOptions,
  type SlicerTarget,
} from './slicers'

export type { ExportOptions, SlicerTarget } from './slicers'

/** Bed center used for initial placement (fits typical 220–256 mm beds). */
const BED_CENTER: Record<SlicerTarget, [number, number]> = {
  bambu: [128, 128],
  orca: [128, 128],
  creality: [110, 110],
  prusa: [125, 105],
  generic: [0, 0],
}

const BAMBU_VERSION = bambuTemplates.version ?? '02.09.02.65'

type BambuConfig = Record<string, unknown>

/** Full project_settings for a Bambu printer (system preset names intact). */
function bambuPrinterConfig(printerId: string | undefined): BambuConfig {
  const printers = bambuTemplates.printers
  const p = printers.find((x) => x.id === printerId) ?? printers[0]
  const cfg: BambuConfig = { ...bambuTemplates.base, ...p.diff }
  for (const k of p.removed) delete cfg[k]
  return cfg
}

/** Center of a Bambu `printable_area` polygon like ["0x0","256x0",…]. */
function printableCenter(cfg: BambuConfig): [number, number] | null {
  const area = cfg.printable_area
  if (!Array.isArray(area) || area.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const pt of area) {
    const [x, y] = String(pt).split('x').map(Number)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2]
}

const APPLICATION: Record<SlicerTarget, string> = {
  bambu: `BambuStudio-${BAMBU_VERSION}`,
  orca: `BambuStudio-${BAMBU_VERSION}`,
  creality: `BambuStudio-${BAMBU_VERSION}`,
  prusa: 'PrusaSlicer-2.9.6',
  generic: 'EasyGamut',
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function rgbHex(f: FilamentProfile): string {
  const h = (n: number) => n.toString(16).padStart(2, '0')
  return `#${h(f.rgb.r)}${h(f.rgb.g)}${h(f.rgb.b)}`.toUpperCase()
}

function fmtMm(n: number): string {
  return String(Math.round(n * 10000) / 10000)
}

function uuid(): string {
  return crypto.randomUUID()
}

const IDENTITY_4X4 = '1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1'

/**
 * Build 3MF model XML as binary chunks so we never allocate one giant JS
 * string (which throws "Invalid string length" on large sheets).
 */
class XmlChunkWriter {
  private readonly encoder = new TextEncoder()
  private readonly parts: Uint8Array[] = []
  private buffer = ''
  private readonly flushAt: number

  constructor(flushAt = 256_000) {
    this.flushAt = flushAt
  }

  write(s: string) {
    this.buffer += s
    if (this.buffer.length >= this.flushAt) this.flush()
  }

  writeVertex(x: number, y: number, z: number) {
    this.write(
      `<vertex x="${x.toFixed(3)}" y="${y.toFixed(3)}" z="${z.toFixed(3)}"/>`,
    )
  }

  writeTriangle(v1: number, v2: number, v3: number, materialIndex?: number) {
    this.write(
      materialIndex == null
        ? `<triangle v1="${v1}" v2="${v2}" v3="${v3}"/>`
        : `<triangle v1="${v1}" v2="${v2}" v3="${v3}" pid="1" p1="${materialIndex}"/>`,
    )
  }

  flush() {
    if (this.buffer.length === 0) return
    this.parts.push(this.encoder.encode(this.buffer))
    this.buffer = ''
  }

  toUint8Array(): Uint8Array {
    this.flush()
    let total = 0
    for (const p of this.parts) total += p.length
    const out = new Uint8Array(total)
    let offset = 0
    for (const p of this.parts) {
      out.set(p, offset)
      offset += p.length
    }
    return out
  }
}

interface Offset {
  x: number
  y: number
  z: number
}

/** XY center and lowest Z across all meshes. */
function meshesOrigin(meshes: TriMesh[]): Offset {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const m of meshes) {
    const v = m.vertices
    for (let i = 0; i < v.length; i += 3) {
      if (v[i] < minX) minX = v[i]
      if (v[i] > maxX) maxX = v[i]
      if (v[i + 1] < minY) minY = v[i + 1]
      if (v[i + 1] > maxY) maxY = v[i + 1]
      if (v[i + 2] < minZ) minZ = v[i + 2]
    }
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, z: minZ }
}

function writeVertices(w: XmlChunkWriter, mesh: TriMesh, o: Offset) {
  const v = mesh.vertices
  for (let i = 0; i < v.length; i += 3) {
    w.writeVertex(v[i] - o.x, v[i + 1] - o.y, v[i + 2] - o.z)
  }
}

function writeTriangles(
  w: XmlChunkWriter,
  mesh: TriMesh,
  vertexBase: number,
  materialIndex?: number,
) {
  const idx = mesh.indices
  for (let i = 0; i < idx.length; i += 3) {
    w.writeTriangle(
      idx[i] + vertexBase,
      idx[i + 1] + vertexBase,
      idx[i + 2] + vertexBase,
      materialIndex,
    )
  }
}

function contentTypes(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="config" ContentType="text/plain"/>
 <Default Extension="json" ContentType="application/json"/>
 <Default Extension="txt" ContentType="text/plain"/>
</Types>
`
}

function rootRels(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function filamentListTxt(
  meshes: TriMesh[],
  filaments: Record<FilamentId, FilamentProfile>,
  layerHeightMm: number,
): string {
  const rows = meshes
    .map(
      (m) =>
        `${filamentSlot(m.filament)}\t${m.name}\t${rgbHex(filaments[m.filament])}`,
    )
    .join('\n')
  return (
    `# EasyGamut filament map (manual fallback)\n` +
    `# Layer height AND first layer height must both be ${fmtMm(layerHeightMm)} mm.\n` +
    `# Extruder\tObject\tColor\n${rows}\n`
  )
}

// ---------------------------------------------------------------------------
// Bambu Studio / Orca Slicer / Creality Print
// ---------------------------------------------------------------------------

function slotColors(filaments: Record<FilamentId, FilamentProfile>): string[] {
  return FILAMENT_SLOTS.map((id) => rgbHex(filaments[id]))
}

/** Bambu Studio: the selected printer's complete system-preset project. */
function bambuStudioProjectSettings(
  filaments: Record<FilamentId, FilamentProfile>,
  opts: ExportOptions,
): BambuConfig {
  const cfg = bambuPrinterConfig(opts.bambuPrinter)
  const lh = fmtMm(opts.layerHeightMm)
  const changed: string[] = []
  if (cfg.initial_layer_print_height !== lh) changed.push('initial_layer_print_height')
  if (cfg.layer_height !== lh) changed.push('layer_height')
  cfg.layer_height = lh
  cfg.initial_layer_print_height = lh
  cfg.filament_colour = slotColors(filaments)
  const diffs = Array.isArray(cfg.different_settings_to_system)
    ? [...(cfg.different_settings_to_system as string[])]
    : []
  if (diffs.length) {
    diffs[0] = changed.join(';')
    cfg.different_settings_to_system = diffs
  }
  return cfg
}

/** Orca / Creality Print: minimal project, their own printer presets stay. */
function bambuForkProjectSettings(
  filaments: Record<FilamentId, FilamentProfile>,
  layerHeightMm: number,
): BambuConfig {
  const lh = fmtMm(layerHeightMm)
  const n = FILAMENT_SLOTS.length
  return {
    from: 'project',
    name: 'project_settings',
    version: BAMBU_VERSION,
    layer_height: lh,
    initial_layer_print_height: lh,
    filament_colour: slotColors(filaments),
    filament_type: FILAMENT_SLOTS.map(() => 'PLA'),
    extruder_colour: FILAMENT_SLOTS.map(() => ''),
    filament_map: FILAMENT_SLOTS.map(() => '1'),
    filament_map_mode: 'Auto For Flush',
    filament_ids: [],
    flush_volumes_matrix: Array.from({ length: n * n }, (_, i) =>
      i % (n + 1) === 0 ? '0' : '280',
    ),
    flush_volumes_vector: Array.from({ length: n * 2 }, () => '140'),
  }
}

function bambuModelSettings(
  meshes: TriMesh[],
  objectId: number,
  layerHeightMm: number,
): string {
  const lh = fmtMm(layerHeightMm)
  const totalFaces = meshes.reduce((s, m) => s + m.indices.length / 3, 0)
  const parts = meshes
    .map((m, i) => {
      const faces = m.indices.length / 3
      return `    <part id="${i + 1}" subtype="normal_part">
      <metadata key="name" value="${esc(m.name)}"/>
      <metadata key="matrix" value="${IDENTITY_4X4}"/>
      <metadata key="extruder" value="${filamentSlot(m.filament)}"/>
      <mesh_stat face_count="${faces}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
    </part>`
    })
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="${objectId}">
    <metadata key="name" value="EasyGamut CMYBW"/>
    <metadata key="extruder" value="1"/>
    <metadata key="layer_height" value="${lh}"/>
    <metadata face_count="${totalFaces}"/>
${parts}
  </object>
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value=""/>
    <metadata key="locked" value="false"/>
    <model_instance>
      <metadata key="object_id" value="${objectId}"/>
      <metadata key="instance_id" value="0"/>
      <metadata key="identify_id" value="${objectId + 100}"/>
    </model_instance>
  </plate>
  <assemble>
  </assemble>
</config>
`
}

async function exportBambuFamily(
  meshes: TriMesh[],
  filaments: Record<FilamentId, FilamentProfile>,
  opts: ExportOptions,
): Promise<JSZip> {
  const origin = meshesOrigin(meshes)
  const projectSettings =
    opts.slicer === 'bambu'
      ? bambuStudioProjectSettings(filaments, opts)
      : bambuForkProjectSettings(filaments, opts.layerHeightMm)
  const [bx, by] =
    (opts.slicer === 'bambu' ? printableCenter(projectSettings) : null) ??
    BED_CENTER[opts.slicer]
  const objectId = meshes.length + 1
  const app = APPLICATION[opts.slicer]
  const ns =
    `xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" ` +
    `xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" ` +
    `xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" ` +
    `requiredextensions="p"`

  // Part meshes live in a sub-model, exactly like Bambu Studio writes them.
  const w = new XmlChunkWriter()
  w.write(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<model unit="millimeter" xml:lang="en-US" ${ns}>` +
      `<metadata name="BambuStudio:3mfVersion">1</metadata><resources>`,
  )
  meshes.forEach((m, i) => {
    w.write(
      `<object id="${i + 1}" p:UUID="${uuid()}" type="model"><mesh><vertices>`,
    )
    writeVertices(w, m, origin)
    w.write(`</vertices><triangles>`)
    writeTriangles(w, m, 0)
    w.write(`</triangles></mesh></object>`)
  })
  w.write(`</resources><build/></model>`)

  const components = meshes
    .map(
      (_, i) =>
        `<component p:path="/3D/Objects/object_1.model" objectid="${i + 1}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`,
    )
    .join('\n    ')
  const mainModel = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" ${ns}>
 <metadata name="Application">${app}</metadata>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <metadata name="CreationDate">${today()}</metadata>
 <metadata name="ModificationDate">${today()}</metadata>
 <metadata name="Title">EasyGamut CMYBW</metadata>
 <resources>
  <object id="${objectId}" p:UUID="${uuid()}" type="model">
   <components>
    ${components}
   </components>
  </object>
 </resources>
 <build p:UUID="${uuid()}">
  <item objectid="${objectId}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 ${bx} ${by} 0" printable="1"/>
 </build>
</model>
`

  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypes())
  zip.file('_rels/.rels', rootRels())
  zip.file('3D/3dmodel.model', mainModel)
  zip.file(
    '3D/_rels/3dmodel.model.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/Objects/object_1.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`,
  )
  zip.file('3D/Objects/object_1.model', w.toUint8Array())
  zip.file(
    'Metadata/model_settings.config',
    bambuModelSettings(meshes, objectId, opts.layerHeightMm),
  )
  zip.file(
    'Metadata/project_settings.config',
    JSON.stringify(projectSettings, null, 4),
  )
  zip.file(
    'Metadata/slice_info.config',
    `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header>
    <header_item key="X-BBL-Client-Type" value="slicer"/>
    <header_item key="X-BBL-Client-Version" value="${BAMBU_VERSION}"/>
  </header>
</config>
`,
  )
  return zip
}

// ---------------------------------------------------------------------------
// PrusaSlicer
// ---------------------------------------------------------------------------

function prusaPrintConfig(
  filaments: Record<FilamentId, FilamentProfile>,
  layerHeightMm: number,
): string {
  const lh = fmtMm(layerHeightMm)
  const colors = slotColors(filaments).join(';')
  const lines = [
    `; generated by ${APPLICATION.prusa} on ${today()} (EasyGamut)`,
    '',
    `; layer_height = ${lh}`,
    `; first_layer_height = ${lh}`,
    `; extruder_colour = ${colors}`,
    `; filament_colour = ${colors}`,
    `; nozzle_diameter = ${FILAMENT_SLOTS.map(() => '0.4').join(',')}`,
  ]
  return lines.join('\n') + '\n'
}

async function exportPrusa(
  meshes: TriMesh[],
  filaments: Record<FilamentId, FilamentProfile>,
  opts: ExportOptions,
): Promise<JSZip> {
  const origin = meshesOrigin(meshes)
  const [bx, by] = BED_CENTER.prusa
  const lh = fmtMm(opts.layerHeightMm)

  // One object; each color is a volume addressed by triangle index range.
  const w = new XmlChunkWriter()
  w.write(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<model unit="millimeter" xml:lang="en-US" ` +
      `xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" ` +
      `xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06">` +
      `<metadata name="slic3rpe:Version3mf">1</metadata>` +
      `<metadata name="Title">EasyGamut CMYBW</metadata>` +
      `<metadata name="CreationDate">${today()}</metadata>` +
      `<metadata name="ModificationDate">${today()}</metadata>` +
      `<metadata name="Application">${APPLICATION.prusa}</metadata>` +
      `<resources><object id="1" type="model"><mesh><vertices>`,
  )
  for (const m of meshes) writeVertices(w, m, origin)
  w.write(`</vertices><triangles>`)
  const ranges: { first: number; last: number }[] = []
  let vBase = 0
  let tBase = 0
  for (const m of meshes) {
    writeTriangles(w, m, vBase)
    const tris = m.indices.length / 3
    ranges.push({ first: tBase, last: tBase + tris - 1 })
    vBase += m.vertices.length / 3
    tBase += tris
  }
  w.write(
    `</triangles></mesh></object></resources><build>` +
      `<item objectid="1" transform="1 0 0 0 1 0 0 0 1 ${bx} ${by} 0" printable="1"/>` +
      `</build></model>`,
  )

  const volumes = meshes
    .map(
      (m, i) => `  <volume firstid="${ranges[i].first}" lastid="${ranges[i].last}">
   <metadata type="volume" key="name" value="${esc(m.name)}"/>
   <metadata type="volume" key="volume_type" value="ModelPart"/>
   <metadata type="volume" key="matrix" value="${IDENTITY_4X4}"/>
   <metadata type="volume" key="extruder" value="${filamentSlot(m.filament)}"/>
   <mesh edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
  </volume>`,
    )
    .join('\n')
  const modelConfig = `<?xml version="1.0" encoding="UTF-8"?>
<config>
 <object id="1" instances_count="1">
  <metadata type="object" key="name" value="EasyGamut CMYBW"/>
  <metadata type="object" key="layer_height" value="${lh}"/>
${volumes}
 </object>
</config>
`

  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypes())
  zip.file('_rels/.rels', rootRels())
  zip.file('3D/3dmodel.model', w.toUint8Array())
  zip.file('Metadata/Slic3r_PE_model.config', modelConfig)
  zip.file(
    'Metadata/Slic3r_PE.config',
    prusaPrintConfig(filaments, opts.layerHeightMm),
  )
  return zip
}

// ---------------------------------------------------------------------------
// Generic
// ---------------------------------------------------------------------------

async function exportGeneric(
  meshes: TriMesh[],
  filaments: Record<FilamentId, FilamentProfile>,
): Promise<JSZip> {
  const basematerials = meshes
    .map((m) => {
      const hex = rgbHex(filaments[m.filament]).slice(1)
      return `<base name="${esc(m.name)}" displaycolor="#${hex}FF"/>`
    })
    .join('')

  const w = new XmlChunkWriter()
  w.write(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<model unit="millimeter" xml:lang="en-US" ` +
      `xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" ` +
      `xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">` +
      `<metadata name="Application">EasyGamut</metadata>` +
      `<metadata name="Title">CMYBW Color Sheet</metadata>` +
      `<resources><basematerials id="1">${basematerials}</basematerials>`,
  )
  const none: Offset = { x: 0, y: 0, z: 0 }
  meshes.forEach((m, i) => {
    w.write(
      `<object id="${i + 2}" name="${esc(m.name)}" type="model"><mesh><vertices>`,
    )
    writeVertices(w, m, none)
    w.write(`</vertices><triangles>`)
    writeTriangles(w, m, 0, i)
    w.write(`</triangles></mesh></object>`)
  })
  w.write(`</resources><build>`)
  meshes.forEach((_, i) => w.write(`<item objectid="${i + 2}"/>`))
  w.write(`</build></model>`)

  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypes())
  zip.file('_rels/.rels', rootRels())
  zip.file('3D/3dmodel.model', w.toUint8Array())
  return zip
}

export async function exportThreeMF(
  meshes: TriMesh[],
  filaments: Record<FilamentId, FilamentProfile>,
  opts: ExportOptions = { slicer: 'generic', layerHeightMm: 0.12 },
): Promise<Blob> {
  if (meshes.length === 0) {
    throw new Error('Nothing to export — no geometry was generated.')
  }

  const zip =
    opts.slicer === 'prusa'
      ? await exportPrusa(meshes, filaments, opts)
      : opts.slicer === 'generic'
        ? await exportGeneric(meshes, filaments)
        : await exportBambuFamily(meshes, filaments, opts)

  zip.file(
    'Metadata/filament_list.txt',
    filamentListTxt(meshes, filaments, opts.layerHeightMm),
  )

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 1 },
  })
}