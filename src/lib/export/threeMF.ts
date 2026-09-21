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

/** Build mesh XML using a string buffer to avoid huge intermediate arrays. */
function appendMeshObject(
  parts: string[],
  mesh: TriMesh,
  objectId: number,
  materialIndex: number,
) {
  parts.push(
    `  <object id="${objectId}" name="${esc(mesh.name)}" type="model">\n    <mesh>\n      <vertices>\n`,
  )
  const v = mesh.vertices
  for (let i = 0; i < v.length; i += 3) {
    parts.push(
      `        <vertex x="${v[i].toFixed(3)}" y="${v[i + 1].toFixed(3)}" z="${v[i + 2].toFixed(3)}" />\n`,
    )
  }
  parts.push(`      </vertices>\n      <triangles>\n`)
  const idx = mesh.indices
  for (let i = 0; i < idx.length; i += 3) {
    parts.push(
      `        <triangle v1="${idx[i]}" v2="${idx[i + 1]}" v3="${idx[i + 2]}" pid="1" p1="${materialIndex}" />\n`,
    )
  }
  parts.push(`      </triangles>\n    </mesh>\n  </object>\n`)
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
      return `      <base name="${esc(m.name)}" displaycolor="#${hex}FF" />`
    })
    .join('\n')

  const parts: string[] = []
  parts.push(`<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US"
  xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
  xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">
  <metadata name="Application">ChromaSheet</metadata>
  <metadata name="Title">CMYBW Color Sheet</metadata>
  <resources>
    <basematerials id="1">
${basematerialsIndexed}
    </basematerials>
`)

  meshes.forEach((m, i) => appendMeshObject(parts, m, i + 1, i))

  parts.push(`  </resources>\n  <build>\n`)
  meshes.forEach((_, i) => {
    parts.push(`    <item objectid="${i + 1}" />\n`)
  })
  parts.push(`  </build>\n</model>\n`)

  const modelXml = parts.join('')

  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypes())
  zip.folder('_rels')?.file('.rels', rels())
  const folder3d = zip.folder('3D')
  folder3d?.file('3dmodel.model', modelXml)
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

  // DEFLATE is fine at level 1 — much faster than default for large meshes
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
