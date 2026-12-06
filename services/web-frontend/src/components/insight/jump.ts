/** Like jumpTo, for a target that is not on the page yet (its tab was just switched): tries again for a moment. */
export function jumpWhenReady(id: string, tries = 20): void {
  if (jumpTo(id) || tries <= 0) return
  requestAnimationFrame(() => jumpWhenReady(id, tries - 1))
}

/** Scrolls to an element by id, first opening any folded section it sits in. Returns false when there is no such element. */
export function jumpTo(id: string): boolean {
  const el = document.getElementById(id)
  if (!el) return false
  // A folded report opens when you jump to it, otherwise you land on a closed row. Closest-first would stop at the
  // target itself, so walk up through every enclosing <details>.
  for (let d: Element | null = el instanceof HTMLDetailsElement ? el : el.closest('details'); d; d = d.parentElement?.closest('details') ?? null) {
    ;(d as HTMLDetailsElement).open = true
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  return true
}
