import { useState } from 'react'
import { GraduationCap } from 'lucide-react'
import { isSeen, markSeen, unmarkSeen, type KeyValueStore } from './introSeen'
import { useViewMode } from './viewModeContext'

const muted = { color: 'var(--color-text-muted, #64748b)' }

function store(): KeyValueStore | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * An explanation that shows in full until it has been read, then folds to one line that opens it again.
 * Nothing is removed: "About this page" always brings the full text back.
 */
export function IntroNote({ id, title = 'About this page', children }: { id: string; title?: string; children: React.ReactNode }) {
  const [seen, setSeen] = useState(() => isSeen(store(), id))
  const detailed = useViewMode().mode === 'detailed'
  // Detailed keeps the full text on screen and leaves the reader's "folded" choice alone for when they switch back.
  if (detailed) return <div className="max-w-3xl text-lg" style={muted}>{children}</div>
  if (seen)
    return (
      <button type="button" className="inline-flex items-center gap-1 text-sm underline" style={muted} onClick={() => { unmarkSeen(store(), id); setSeen(false) }}>
        <GraduationCap className="h-4 w-4" aria-hidden="true" /> {title}
      </button>
    )
  return (
    <div className="space-y-2">
      <div className="max-w-3xl text-lg" style={muted}>{children}</div>
      <button type="button" className="text-sm underline" onClick={() => { markSeen(store(), id); setSeen(true) }}>Got it, fold this away</button>
    </div>
  )
}
