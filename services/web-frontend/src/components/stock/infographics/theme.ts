/** Theme colours the slides share. */
export const accent = 'var(--color-primary, #2563eb)'
export const good = 'var(--tone-good, #0A8F80)'
export const bad = 'var(--tone-bad, #D4501A)'
export const warn = '#d97706'
export const line = 'var(--color-border, #e2e8f0)'
export const ink = 'var(--color-text-primary, currentColor)'
export const soft = 'var(--color-text-muted, #4b5563)'
export const tint = (c: string, pct = 12) => `color-mix(in srgb, ${c} ${pct}%, transparent)`
