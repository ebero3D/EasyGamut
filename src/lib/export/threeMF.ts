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
      return `    <object id="${i + 1}">
      <metadata key="name" value="${esc(m.name)}"/>
      <metadata key="extruder" value="${extruder}"/>
      <metadata key="extruder_color" value=""/>
    </object>`
    })
    .join('\n')

  return `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="1" instances_count="1">
${objects}
  </object>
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

  // Minimal JSON-ish settings many Prusa-derived slicers accept inside 3MF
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

  const objectsIndexed = meshes
    .map((m, i) => {
      const verts: string[] = []
      for (let vi = 0; vi < m.vertices.length; vi += 3) {
        verts.push(
          `         <vertex x="${m.vertices[vi].toFixed(4)}" y="${m.vertices[vi + 1].toFixed(4)}" z="${m.vertices[vi + 2].toFixed(4)}" />`,
        )
      }
      const tris: string[] = []
      for (let ti = 0; ti < m.indices.length; ti += 3) {
        tris.push(
          `         <triangle v1="${m.indices[ti]}" v2="${m.indices[ti + 1]}" v3="${m.indices[ti + 2]}" pid="1" p1="${i}" />`,
        )
      }
      return `  <object id="${i + 1}" name="${esc(m.name)}" type="model">
    <mesh>
      <vertices>
${verts.join('\n')}
      </vertices>
      <triangles>
${tris.join('\n')}
      </triangles>
    </mesh>
  </object>`
    })
    .join('\n')

  const buildItems = meshes
    .map((_, i) => `    <item objectid="${i + 1}" />`)
    .join('\n')

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US"
  xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
  xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">
  <metadata name="Application">ChromaSheet</metadata>
  <metadata name="Title">CMYBW Color Sheet</metadata>
  <resources>
    <basematerials id="1">
${basematerialsIndexed}
    </basematerials>
${objectsIndexed}
  </resources>
  <build>
${buildItems}
  </build>
</model>
`

  const zip = new JSZip()
  zip.file('[Content_Types].xml', contentTypes())
  zip.folder('_rels')?.file('.rels', rels())
  const folder3d = zip.folder('3D')
  folder3d?.file('3dmodel.model', modelXml)
  folder3d?.folder('_rels')?.file('3dmodel.model.rels', modelRels())

  const meta = zip.folder('Metadata')
  meta?.file('model_settings.config', buildModelSettings(meshes))
  meta?.file('project_settings.config', buildProjectSettings(meshes, filaments))

  // Bambu / Orca often look for filament list in a slicer config; add a simple companion
  const filamentList = meshes
    .map((m, i) => `${i + 1}\t${m.name}\t${rgbHex(filaments[m.filament])}`)
    .join('\n')
  meta?.file(
    'filament_list.txt',
    `# ChromaSheet filament map (manual fallback)\n# Index\tName\tColor\n${filamentList}\n`,
  )

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
