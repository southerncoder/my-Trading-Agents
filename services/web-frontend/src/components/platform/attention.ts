import { lineSeverity } from './status'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** One line saying what needs a look on the Platform page, or null when the last run was clean and every service answers. */
export function attentionSummary(lines: string[], services: { ok: boolean }[]): string | null {
  const sev = lines.map(lineSeverity)
  const problems = sev.filter((s) => s === 'problem').length
  const warnings = sev.filter((s) => s === 'warning').length
  const down = services.filter((s) => !s.ok).length
  const run: string[] = []
  if (problems) run.push(plural(problems, 'problem', 'problems'))
  const runText = run.length ? `${run[0]} in the last run${warnings ? `, ${warnings} to check` : ''}` : warnings ? `${warnings} to check from the last run` : ''
  const parts = [runText, down ? `${plural(down, 'data service', 'data services')} not answering` : ''].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}
