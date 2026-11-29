/** Remembers which intro notes a reader has folded away. Browser storage can be blocked, so every call is safe to fail. */
export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const k = (id: string) => `intro-seen:${id}`

export function isSeen(store: KeyValueStore | null, id: string): boolean {
  try {
    return store?.getItem(k(id)) === '1'
  } catch {
    return false
  }
}
export function markSeen(store: KeyValueStore | null, id: string): void {
  try {
    store?.setItem(k(id), '1')
  } catch {
    /* storage blocked: the note stays open */
  }
}
export function unmarkSeen(store: KeyValueStore | null, id: string): void {
  try {
    store?.removeItem(k(id))
  } catch {
    /* storage blocked */
  }
}
