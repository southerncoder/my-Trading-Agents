import type { Theme } from './index'

export type PresetId = 'amber' | 'green' | 'white' | 'blue'
export type Density = 'compact' | 'normal' | 'roomy'
export interface TerminalColors {
  background: string
  text: string
  accent: string
  gain: string
  loss: string
  border: string
}
export interface TerminalSettings {
  /** The preset the colors started from; 'custom' once a color was edited by hand. */
  preset: PresetId | 'custom'
  font: string
  /** Only used when font is 'custom': the name of a font installed on this computer. */
  customFont: string
  fontSize: number
  density: Density
  colors: TerminalColors
}

export const PRESETS: Record<PresetId, { label: string; colors: TerminalColors }> = {
  amber: { label: 'Amber on black', colors: { background: '#000000', text: '#FFB000', accent: '#FFD060', gain: '#3DDC84', loss: '#FF4D4D', border: '#5A4410' } },
  green: { label: 'Green phosphor', colors: { background: '#000000', text: '#33FF66', accent: '#B8FFC8', gain: '#33FF66', loss: '#FF5555', border: '#14602B' } },
  white: { label: 'White on black', colors: { background: '#000000', text: '#E6E6E6', accent: '#FFFFFF', gain: '#00D084', loss: '#FF5C5C', border: '#444444' } },
  blue: { label: 'Ice blue', colors: { background: '#02060F', text: '#8FD3FF', accent: '#5CC8FF', gain: '#3DDC84', loss: '#FF6B6B', border: '#1D3E5E' } },
}

export const FONTS: { id: string; label: string; stack: string }[] = [
  { id: 'plex', label: 'IBM Plex Mono', stack: '"IBM Plex Mono", ui-monospace, monospace' },
  { id: 'jetbrains', label: 'JetBrains Mono', stack: '"JetBrains Mono", ui-monospace, monospace' },
  { id: 'fira', label: 'Fira Code', stack: '"Fira Code", ui-monospace, monospace' },
  { id: 'source', label: 'Source Code Pro', stack: '"Source Code Pro", ui-monospace, monospace' },
  { id: 'system', label: 'Your system monospace', stack: 'ui-monospace, "Cascadia Mono", Consolas, Menlo, monospace' },
]

export const DEFAULT_SETTINGS: TerminalSettings = {
  preset: 'amber',
  font: 'plex',
  customFont: '',
  fontSize: 13,
  density: 'compact',
  colors: { ...PRESETS.amber.colors },
}

const HEX = /^#[0-9a-f]{6}$/i
const isHex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v)
const COLOR_KEYS = ['background', 'text', 'accent', 'gain', 'loss', 'border'] as const

/** Letters, digits, spaces, dots and hyphens only: a font name goes into CSS, so nothing else may get through. */
const cleanFontName = (v: unknown) => (typeof v === 'string' ? v.replace(/[^A-Za-z0-9 .-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) : '')

/** Reads what was saved in the browser. Anything missing or invalid falls back to the default, field by field. */
export function parseSettings(raw: string | null): TerminalSettings {
  let o: unknown
  try {
    o = raw ? JSON.parse(raw) : null
  } catch {
    o = null
  }
  const base = DEFAULT_SETTINGS
  if (!o || typeof o !== 'object' || Array.isArray(o)) return { ...base, colors: { ...base.colors } }
  const r = o as Record<string, unknown>
  const c = (r.colors && typeof r.colors === 'object' ? r.colors : {}) as Record<string, unknown>
  const colors = Object.fromEntries(COLOR_KEYS.map((k) => [k, isHex(c[k]) ? c[k] : base.colors[k]])) as unknown as TerminalColors
  const preset = r.preset === 'custom' || (typeof r.preset === 'string' && r.preset in PRESETS) ? (r.preset as TerminalSettings['preset']) : base.preset
  const font = r.font === 'custom' || FONTS.some((f) => f.id === r.font) ? (r.font as string) : base.font
  const size = typeof r.fontSize === 'number' && Number.isFinite(r.fontSize) ? Math.min(16, Math.max(11, Math.round(r.fontSize))) : base.fontSize
  const density = r.density === 'compact' || r.density === 'normal' || r.density === 'roomy' ? r.density : base.density
  const customFont = cleanFontName(r.customFont)
  return { preset, font: font === 'custom' && !customFont ? base.font : font, customFont, fontSize: size, density, colors }
}

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const lin = (v: number) => {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const luminance = (h: string) => {
  const [r, g, b] = rgb(h)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** WCAG contrast ratio between two #rrggbb colors, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Blends a toward b; t = 0 gives a, t = 1 gives b. */
export function mixHex(a: string, b: string, t: number): string {
  const [x, y] = [rgb(a), rgb(b)]
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')
}

export function readability(s: TerminalSettings): { ok: boolean; ratio: number } {
  const ratio = contrastRatio(s.colors.text, s.colors.background)
  return { ok: ratio >= 4.5, ratio }
}

export function fontStack(s: Pick<TerminalSettings, 'font' | 'customFont'>): string {
  if (s.font === 'custom' && s.customFont) return `"${s.customFont}", ui-monospace, monospace`
  return (FONTS.find((f) => f.id === s.font) ?? FONTS[0]).stack
}

/** The Theme the rest of the app already understands, built from the Terminal settings. */
/** Mixes text toward the background, but never past minContrast so dim text stays legible. */
function fade(text: string, bg: string, t: number, wanted: number): string {
  // Always leave the step a little dimmer than the text itself, even when the text only just clears the target.
  const minContrast = Math.min(wanted, contrastRatio(text, bg) - 0.4)
  for (let x = t; x > 0; x -= 0.01) {
  const c = mixHex(text, bg, x)
  if (contrastRatio(c, bg) >= minContrast) return c
  }
  return text
}

export function terminalTheme(s: TerminalSettings): Theme {
  const { background: bg, text, accent, gain, loss, border } = s.colors
  const stack = fontStack(s)
  // Cards sit on this lighter surface, which is the harder background for dim text, so fade against it.
  const surface = mixHex(bg, text, 0.06)
  return {
    name: 'terminal',
    displayName: 'Terminal',
    colors: {
      primary: accent,
      secondary: text,
      accent,
      background: bg,
      surface,
      text: { primary: text, secondary: fade(text, surface, 0.25, 12), muted: fade(text, surface, 0.45, 11) },
      bull: gain,
      bear: loss,
      neutral: fade(text, surface, 0.45, 11),
      border,
      shadow: 'transparent',
    },
    fonts: { primary: stack, secondary: stack, mono: stack },
    spacing: { xs: '0.2rem', sm: '0.4rem', md: '0.7rem', lg: '1rem', xl: '1.5rem' },
    borderRadius: { sm: '0', md: '0', lg: '0' },
    shadows: { sm: 'none', md: 'none', lg: 'none' },
  }
}
