import type { KeyValueStore } from './introSeen'

/** Learning: folds start the way each page chose, and intro notes fold away once read. Detailed: every fold is open and intros stay in full. */
export type ViewMode = 'learning' | 'detailed'

const KEY = 'view-mode'

export function readMode(store: KeyValueStore | null): ViewMode {
  try {
    return store?.getItem(KEY) === 'detailed' ? 'detailed' : 'learning'
  } catch {
    return 'learning'
  }
}
export function writeMode(store: KeyValueStore | null, mode: ViewMode): void {
  try {
    store?.setItem(KEY, mode)
  } catch {
    /* storage blocked: the choice lasts until the page is reloaded */
  }
}
/** Whether a fold starts open: Detailed opens everything, Learning keeps the page's own choice. */
export function foldOpen(mode: ViewMode, pageDefault: boolean): boolean {
  return mode === 'detailed' || pageDefault
}
