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

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 5000)
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width, height)
    mount.appendChild(renderer.domElement)

    const ambient = new THREE.AmbientLight(0xffffff, 0.85)
    scene.add(ambient)
    const key = new THREE.DirectionalLight(0xffffff, 0.75)
    key.position.set(30, -40, 90)
    scene.add(key)
    const rim = new THREE.DirectionalLight(0x9ad5ff, 0.25)
    rim.position.set(-40, 30, 40)
    scene.add(rim)

    const group = new THREE.Group()
    scene.add(group)

    let maxX = 1
    let maxY = 1
    let maxZ = 0.1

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
        roughness: 0.72,
        metalness: 0.02,
        flatShading: true,
        side: THREE.DoubleSide,
      })
      group.add(new THREE.Mesh(geo, mat))
    }

    // Center sheet at origin; Z up toward camera slightly
    group.position.set(-maxX / 2, -maxY / 2, -maxZ / 2)

    const span = Math.max(maxX, maxY, 1)
    // View from below (first-layer / print face) so colors aren't hidden by white backing
    camera.position.set(span * 0.08, -span * 0.65, -span * 0.7)
    camera.up.set(0, 0, 1)
    camera.lookAt(0, 0, 0)

    let frame = 0
    let t0 = performance.now()
    let dragging = false
    let lastX = 0
    let rotZ = 0.2

    const onDown = (e: PointerEvent) => {
      dragging = true
      lastX = e.clientX
      renderer.domElement.setPointerCapture(e.pointerId)
    }
    const onMove = (e: PointerEvent) => {
      if (!dragging) return
      rotZ += (e.clientX - lastX) * 0.005
      lastX = e.clientX
    }
    const onUp = (e: PointerEvent) => {
      dragging = false
      try {
        renderer.domElement.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointermove', onMove)
    renderer.domElement.addEventListener('pointerup', onUp)

    const animate = (now: number) => {
      const t = (now - t0) / 1000
      const idle = dragging ? 0 : Math.sin(t * 0.35) * 0.1
      group.rotation.z = rotZ + idle
      group.rotation.x = -0.25
      renderer.render(scene, camera)
      frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)

    const onResize = () => {
      const w = mount.clientWidth
      const h = mount.clientHeight
      camera.aspect = w / Math.max(1, h)
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    const ro = new ResizeObserver(onResize)
    ro.observe(mount)

    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointermove', onMove)
      renderer.domElement.removeEventListener('pointerup', onUp)
      renderer.dispose()
      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement)
      }
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose()
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
          else obj.material.dispose()
        }
      })
    }
  }, [meshes, filaments])

  if (meshes.length === 0) {
    return (
      <div
        className={`flex items-center justify-center text-sm text-[var(--color-fog)] ${className ?? ''}`}
      >
        Building sheet preview…
      </div>
    )
  }

  return <div ref={mountRef} className={className} />
}
