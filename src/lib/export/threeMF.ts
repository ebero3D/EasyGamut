import JSZip from 'jszip'
import type { FilamentId, FilamentProfile } from '../color/filaments'
import type { TriMesh } from '../geometry/sheet'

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

function buildModelSettings(meshes: TriMesh[]): string {
  const objects = meshes
    .map((m, i) => {
      const extruder = i + 1
      return `  <object id="${i + 1}">
    <metadata key="name" value="${esc(m.name)}"/>
    <metadata key="extruder" value="${extruder}"/>
  </object>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<config>
${objects}
</config>
`
}

function buildProjectSettings(
  meshes: TriMesh[],
  filaments: Record<FilamentId, FilamentProfile>,
): string {
  const colors = meshes.map((m) => rgbHex(filaments[m.filament]))
  const types = meshes.map(() => 'PLA')
  const names = meshes.map((m) => filaments[m.filament].name)

  const settings = {
    filament_colour: colors,
    filament_type: types,
    filament_settings_id: names,
  }
  return JSON.stringify(settings, null, 2)
}

function contentTypes(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
  <Default Extension="config" ContentType="text/plain"/>
  <Default Extension="json" ContentType="application/json"/>
</Types>
`
}

function rels(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`
}

function modelRels(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>
`
}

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
    // Compact tags — same schema, fewer bytes than the old indented form.
    this.write(
      `<vertex x="${x.toFixed(3)}" y="${y.toFixed(3)}" z="${z.toFixed(3)}"/>`,
    )
  }

  writeTriangle(v1: number, v2: number, v3: number, materialIndex: number) {
    this.write(
      `<triangle v1="${v1}" v2="${v2}" v3="${v3}" pid="1" p1="${materialIndex}"/>`,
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

function writeMeshObject(
  w: XmlChunkWriter,
  mesh: TriMesh,
  objectId: number,
  materialIndex: number,
) {
  w.write(
    `<object id="${objectId}" name="${esc(mesh.name)}" type="model"><mesh><vertices>`,
  )
  const v = mesh.vertices
  for (let i = 0; i < v.length; i += 3) {
    w.writeVertex(v[i], v[i + 1], v[i + 2])
  }
  w.write(`</vertices><triangles>`)
  const idx = mesh.indices
  for (let i = 0; i < idx.length; i += 3) {
    w.writeTriangle(idx[i], idx[i + 1], idx[i + 2], materialIndex)
  }
  w.write(`</triangles></mesh></object>`)
}

export async function exportThreeMF(
  meshes: TriMesh[],
  filaments: Record<FilamentId, FilamentProfile>,
): Promise<Blob> {
  if (meshes.length === 0) {
    throw new Error('Nothing to export — no geometry was generated.')
  }

  const basematerialsIndexed = meshes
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
      `<metadata name="Application">ChromaSheet</metadata>` +
      `<metadata name="Title">CMYBW Color Sheet</metadata>` +
      `<resources><basematerials id="1">${basematerialsIndexed}</basematerials>`,
  )

  meshes.forEach((m, i) => writeMeshObject(w, m, i + 1, i))

  w.write(`</resources><build>`)
  meshes.forEach((_, i) => {
    w.write(`<item objectid="${i + 1}"/>`)
  })
  w.write(`</build></model>`)

  const modelBytes = w.toUint8Array()

  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypes())
  zip.folder('_rels')?.file('.rels', rels())
  const folder3d = zip.folder('3D')
  // Pass Uint8Array — never a multi-hundred-MB JS string.
  folder3d?.file('3dmodel.model', modelBytes)
  folder3d?.folder('_rels')?.file('3dmodel.model.rels', modelRels())

  const meta = zip.folder('Metadata')
  meta?.file('model_settings.config', buildModelSettings(meshes))
  meta?.file('project_settings.config', buildProjectSettings(meshes, filaments))

  const filamentList = meshes
    .map((m, i) => `${i + 1}\t${m.name}\t${rgbHex(filaments[m.filament])}`)
    .join('\n')
  meta?.file(
    'filament_list.txt',
    `# ChromaSheet filament map (manual fallback)\n# Index\tName\tColor\n${filamentList}\n`,
  )

  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 1 },
  })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
