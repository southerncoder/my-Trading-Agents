import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { GraduationCap } from 'lucide-react'
import { ENTRY } from './glossary'
import type { GlossSegment } from './glossLinks'
import { placePopover } from './popoverPlace'
import { useViewMode } from './viewModeContext'

const accent = 'var(--color-primary, #2563eb)'
const muted = { color: 'var(--color-text-muted, #64748b)' }

/**
 * A glossary word: dotted underline; a card with its short meaning opens on hover (mouse), tap or Enter, with a
 * link to the full entry and a place to learn more. Esc, a tap elsewhere or scrolling closes it. A phone has no
 * hover, so the old tooltip never showed there and a tap left the page.
 */
export function Term({ id, children }: { id: string; children?: React.ReactNode }) {
  const e = ENTRY[id]
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const pinned = useRef(false)
  const byKeyboard = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const trigger = useRef<HTMLButtonElement>(null)
  const card = useRef<HTMLSpanElement>(null)
  const cardId = useId()

  const close = () => {
    // Dismissing a card that has focus returns focus to the word, so a keyboard reader keeps their place.
    if (card.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true })
    window.clearTimeout(timer.current)
    pinned.current = false
    setOpen(false)
    setPos(null)
  }
  const hoverIn = (ev: React.PointerEvent) => {
    if (ev.pointerType !== 'mouse') return
    window.clearTimeout(timer.current)
    setOpen(true)
  }
  const hoverOut = (ev: React.PointerEvent) => {
    if (ev.pointerType !== 'mouse' || pinned.current) return
    timer.current = window.setTimeout(close, 150)
  }

  useLayoutEffect(() => {
    if (!open || !trigger.current || !card.current) return
    const t = trigger.current.getBoundingClientRect()
    const c = card.current.getBoundingClientRect()
    setPos(placePopover(t, { width: window.innerWidth, height: window.innerHeight }, { width: c.width, height: c.height }))
  }, [open])

  // Opened from the keyboard, move focus into the card (its links) once it is placed. Hover and tap leave focus alone.
  useEffect(() => {
    if (!open || !pos || !byKeyboard.current) return
    byKeyboard.current = false
    card.current?.querySelector<HTMLElement>('a')?.focus({ preventScroll: true })
  }, [open, pos])

  useEffect(() => {
    if (!open) return
    const onKey = (k: KeyboardEvent) => {
      if (k.key !== 'Escape') return
      close()
      trigger.current?.focus()
    }
    const onDown = (d: PointerEvent) => {
      const n = d.target as Node
      if (!trigger.current?.contains(n) && !card.current?.contains(n)) close()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  if (!e) return <>{children}</>
  const source = e.sources?.[0]
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        onPointerEnter={hoverIn}
        onPointerLeave={hoverOut}
        onClick={(ev) => {
          if (open && pinned.current) close()
          else {
            byKeyboard.current = ev.detail === 0 // Enter or Space, not a mouse or touch tap
            pinned.current = true
            setOpen(true)
          }
        }}
        className="cursor-help underline decoration-dotted underline-offset-2"
        style={{ font: 'inherit', color: 'inherit', background: 'none', border: 0, padding: 0, textAlign: 'inherit' }}
      >
        {children ?? e.term}
      </button>
      {open &&
        createPortal(
          <span
            ref={card}
            id={cardId}
            role="dialog"
            aria-label={e.term}
            onPointerEnter={hoverIn}
            onPointerLeave={hoverOut}
            style={{
              position: 'fixed',
              left: pos?.left ?? 0,
              top: pos?.top ?? 0,
              visibility: pos ? 'visible' : 'hidden',
              zIndex: 60,
              display: 'block',
              width: 280,
              maxWidth: 'calc(100vw - 16px)',
              padding: 12,
              borderRadius: 10,
              border: '1px solid var(--color-border, #cbd5e1)',
              background: 'var(--color-surface, #fff)',
              color: 'var(--color-text-primary, #0f172a)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
              fontFamily: 'var(--font-primary, system-ui, sans-serif)',
              fontSize: 14,
              fontStyle: 'normal',
              fontWeight: 400,
              lineHeight: 1.45,
              textAlign: 'left',
              textTransform: 'none',
              letterSpacing: 'normal',
            }}
          >
            <strong style={{ display: 'block', marginBottom: 2 }}>{e.term}</strong>
            <span style={{ display: 'block' }}>{e.short}</span>
            <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', marginTop: 8 }}>
              <Link to={`/glossary#${id}`} onClick={close} className="underline" style={{ color: accent }}>
                Full meaning
              </Link>
              {source && (
                <a href={source.url} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: accent }}>
                  {source.name} ↗
                </a>
              )}
            </span>
          </span>,
          document.body,
        )}
    </>
  )
}
/** Plain text with its glossary words linked. With no `gloss` (Detailed mode) the text is shown as it is. */
export function GlossedText({ text, gloss }: { text: string; gloss?: (text: string) => GlossSegment[] }) {
  if (!gloss) return <>{text}</>
  return (
    <>
      {gloss(text).map((g, i) => (g.id ? <Term key={i} id={g.id}>{g.text}</Term> : <span key={i}>{g.text}</span>))}
    </>
  )
}

/**
 * "How to read this chart", folded away under a chart: what it shows, what good looks like, what to watch
 * out for, and the glossary words it uses.
 */
export function ChartGuide({ shows, good, careful, terms = [] }: { shows: string; good?: string; careful?: string; terms?: string[] }) {
  const [choice, setChoice] = useState<boolean | null>(null)
  const detailed = useViewMode().mode === 'detailed'
  const open = choice ?? detailed
  const setOpen = (o: boolean) => setChoice(o)
  return (
    <div className="rounded-lg text-sm" style={{ border: '1px dashed var(--color-border, #cbd5e1)' }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium">
        <GraduationCap className="h-4 w-4" style={{ color: accent }} aria-hidden="true" />
        How to read this chart
        <span className="chevron ml-auto text-xs" data-open={open} style={muted} aria-hidden="true">▼</span>
      </button>
      {open && (
        <div className="space-y-2 px-3 pb-3 leading-relaxed">
          <p><strong>What it shows.</strong> {shows}</p>
          {good && <p><strong>What good looks like.</strong> {good}</p>}
          {careful && <p><strong>Careful.</strong> {careful}</p>}
          {terms.length > 0 && (
            <p style={muted}>
              Words used:{' '}
              {terms.map((t, i) => (
                <span key={t}>
                  {i ? ', ' : ''}
                  <Term id={t} />
                </span>
              ))}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
