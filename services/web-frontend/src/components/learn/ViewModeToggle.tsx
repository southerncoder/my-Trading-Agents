import { useViewMode } from './viewModeContext'

/** Learning / Detailed: Detailed opens every fold on every page, so nothing is ever more than a click away. */
export function ViewModeToggle() {
  const { mode, setMode } = useViewMode()
  const base = 'px-3 py-2 text-sm font-medium'
  const on = { background: 'var(--color-primary, #2563eb)', color: 'var(--color-surface, #fff)' }
  return (
    <div role="group" aria-label="How much to show" className="flex overflow-hidden rounded-lg" style={{ border: '1px solid var(--color-border, #e2e8f0)' }}>
      <button type="button" aria-pressed={mode === 'learning'} title="Explanations and folded detail" className={base} style={mode === 'learning' ? on : undefined} onClick={() => setMode('learning')}>Learning</button>
      <button type="button" aria-pressed={mode === 'detailed'} title="Everything open, nothing folded" className={base} style={mode === 'detailed' ? on : undefined} onClick={() => setMode('detailed')}>Detailed</button>
    </div>
  )
}
