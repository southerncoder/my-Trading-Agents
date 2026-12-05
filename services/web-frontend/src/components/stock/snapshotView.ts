/** What a stock page can say about the copy of a past night it is showing, part by part. */
export interface PartState { ready: boolean; at?: string | null }

const NAMES = { media: 'News and social', extras: 'Short-volume and regulator data' }

/**
 * Each part (news and social; short volume and regulators) is either that night's saved copy or fetched live, and
 * they can differ when a night was only partly saved. A part still loading is left out, so an earlier night's
 * timestamp is never shown against the night now loading. Null when no loaded part is a saved copy.
 */
export function snapshotNotice(media: PartState, extras: PartState, fmt: (iso: string) => string): string | null {
  const parts = [{ name: NAMES.media, p: media }, { name: NAMES.extras, p: extras }].filter((x) => x.p.ready)
  const saved = parts.filter((x) => x.p.at).map((x) => ({ name: x.name, at: x.p.at as string }))
  if (saved.length === 0) return null
  if (saved.length === 2) {
    const [a, b] = saved
    if (fmt(a.at) === fmt(b.at)) return `News, social, short-volume and regulator data below are the copy saved on ${fmt(a.at)}, as that night stood, not today's.`
    return `${a.name} saved on ${fmt(a.at)}; ${b.name.charAt(0).toLowerCase() + b.name.slice(1)} saved on ${fmt(b.at)}. Both are copies, as those nights stood, not today's.`
  }
  const live = parts.filter((x) => !x.p.at)
  return `${saved[0].name} are the copy saved on ${fmt(saved[0].at)}, as that night stood, not today's.${live.length ? ` ${live[0].name} are live.` : ''}`
}

/** The calls up to and including the night shown, for a frozen night: later calls would pile up on its last saved price. */
export function historyThrough<T extends { date: string }>(history: T[], date: string): T[] {
  return history.filter((h) => h.date <= date)
}