/// <reference lib="webworker" />
import type { FilamentId, FilamentProfile } from '../lib/color/filaments'
import { exportThreeMF, type ExportOptions } from '../lib/export/threeMF'
import type { TriMesh } from '../lib/geometry/sheet'

export interface ExportRequest {
  type: 'export'
  meshes: TriMesh[]
  filaments: Record<FilamentId, FilamentProfile>
  options: ExportOptions
}

export interface ExportResult {
  type: 'result'
  buffer: ArrayBuffer
}

export interface ExportError {
  type: 'error'
  message: string
}

self.onmessage = async (ev: MessageEvent<ExportRequest>) => {
  try {
    const msg = ev.data
    if (msg.type !== 'export') return
    const blob = await exportThreeMF(msg.meshes, msg.filaments, msg.options)
    const buffer = await blob.arrayBuffer()
    const result: ExportResult = { type: 'result', buffer }
    self.postMessage(result, [buffer])
  } catch (err) {
    const error: ExportError = {
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    }
    self.postMessage(error)
  }
}
