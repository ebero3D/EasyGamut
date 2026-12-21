import type { FilamentId } from '../color/filaments'

/**
 * Bambu Studio, Orca Slicer and Creality Print share the Bambu project 3MF
 * layout (Orca and Creality Print are Bambu Studio forks). PrusaSlicer uses
 * its own Slic3r_PE metadata. Generic is a plain colored 3MF.
 */
export type SlicerTarget = 'bambu' | 'orca' | 'prusa' | 'creality' | 'generic'

export interface SlicerOption {
  id: SlicerTarget
  label: string
  note: string
}

export const SLICER_OPTIONS: SlicerOption[] = [
  {
    id: 'bambu',
    label: 'Bambu Studio',
    note: 'Opens as a project for your Bambu printer — layer heights and filament colors set.',
  },
  {
    id: 'orca',
    label: 'Orca Slicer (Generic)',
    note: 'Generic Orca / Orca-based slicers (Snapmaker Orca, etc.).',
  },
  {
    id: 'prusa',
    label: 'PrusaSlicer',
    note: 'Opens with layer heights and extruder colors set.',
  },
  {
    id: 'creality',
    label: 'Creality Print',
    note: 'Opens as a project with layer heights and filament colors set.',
  },
  {
    id: 'generic',
    label: 'Generic 3MF',
    note: 'Plain colored 3MF — set the layer height and colors yourself.',
  },
]

/** Must match the ids in bambuTemplates.json (scripts/gen-bambu-templates.py). */
export const BAMBU_PRINTERS: { id: string; label: string }[] = [
  { id: 'x1c', label: 'X1 Carbon' },
  { id: 'x1', label: 'X1' },
  { id: 'x1e', label: 'X1E' },
  { id: 'p1s', label: 'P1S' },
  { id: 'p1p', label: 'P1P' },
  { id: 'p2s', label: 'P2S' },
  { id: 'a1', label: 'A1' },
  { id: 'a1m', label: 'A1 mini' },
  { id: 'h2d', label: 'H2D' },
  { id: 'h2s', label: 'H2S' },
  { id: 'h3c', label: 'H3C' },
  { id: 'p3c', label: 'P3C' },
]

/**
 * Fixed filament slot per color (1-based) for every slicer target, so slot
 * numbers never shift when a color is unused in a particular image.
 */
export const FILAMENT_SLOTS: FilamentId[] = [
  'white',
  'black',
  'yellow',
  'magenta',
  'cyan',
]

export function filamentSlot(id: FilamentId): number {
  return FILAMENT_SLOTS.indexOf(id) + 1
}

export interface ExportOptions {
  slicer: SlicerTarget
  layerHeightMm: number
  /** Bambu Studio printer template id (see BAMBU_PRINTERS). */
  bambuPrinter?: string
}
