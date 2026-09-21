import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import type { FilamentId, FilamentProfile } from '@/lib/color/filaments'
import { filamentDisplayColor } from '@/lib/color/filaments'
import type { TriMesh } from '@/lib/geometry/sheet'

interface SheetViewerProps {
  meshes: TriMesh[]
  filaments: Record<FilamentId, FilamentProfile>
  className?: string
}

export function SheetViewer({ meshes, filaments, className }: SheetViewerProps) {
  const mountRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    const width = mount.clientWidth || 640
    const height = mount.clientHeight || 480

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#0c1218')

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 2000)
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width, height)
    mount.appendChild(renderer.domElement)

    const ambient = new THREE.AmbientLight(0xffffff, 0.7)
    scene.add(ambient)
    const key = new THREE.DirectionalLight(0xffffff, 0.9)
    key.position.set(40, 60, 80)
    scene.add(key)
    const fill = new THREE.DirectionalLight(0x88aacc, 0.35)
    fill.position.set(-50, -20, 30)
    scene.add(fill)

    const group = new THREE.Group()
    scene.add(group)

    let maxX = 1
    let maxY = 1
    let maxZ = 1

    for (const mesh of meshes) {
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(mesh.vertices, 3))
      geo.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
      geo.computeVertexNormals()

      for (let i = 0; i < mesh.vertices.length; i += 3) {
        maxX = Math.max(maxX, mesh.vertices[i])
        maxY = Math.max(maxY, mesh.vertices[i + 1])
        maxZ = Math.max(maxZ, mesh.vertices[i + 2])
      }

      const color = new THREE.Color(filamentDisplayColor(filaments[mesh.filament]))
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.55,
        metalness: 0.05,
        transparent: mesh.filament !== 'black',
        opacity: mesh.filament === 'white' ? 0.92 : 0.88,
      })
      group.add(new THREE.Mesh(geo, mat))
    }

    group.position.set(-maxX / 2, -maxY / 2, -maxZ / 2)

    const span = Math.max(maxX, maxY, 1)
    camera.position.set(span * 0.15, -span * 0.9, span * 0.85)
    camera.lookAt(0, 0, 0)

    let frame = 0
    let t0 = performance.now()
    const animate = (now: number) => {
      const t = (now - t0) / 1000
      group.rotation.z = Math.sin(t * 0.35) * 0.12
      group.rotation.x = 0.55 + Math.sin(t * 0.22) * 0.05
      renderer.render(scene, camera)
      frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)

    const onResize = () => {
      const w = mount.clientWidth
      const h = mount.clientHeight
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    const ro = new ResizeObserver(onResize)
    ro.observe(mount)

    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      renderer.dispose()
      mount.removeChild(renderer.domElement)
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose()
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
          else obj.material.dispose()
        }
      })
    }
  }, [meshes, filaments])

  return <div ref={mountRef} className={className} />
}
