import { PROFESSOR_SECTIONS } from '../components/stock/professorSections'
import { InfographicSlide } from '../components/stock/infographics/InfographicSlide'
import { parseInfographics } from '../components/stock/infographics/spec'
import { trendNotes } from '../components/stock/trend'
import { card } from '../components/today/format'
import type { HistoryPoint } from '../services/nightly'

const files = import.meta.glob('../../../trading-agents/tests/fixtures/professor-infographics.sample.json', { eager: true, import: 'default' })

const night = (date: string, price: number, extra: Partial<HistoryPoint> = {}): HistoryPoint =>
  ({ date, profile: 'dev', price, label: 'Buy if price reaches trigger', decision: 'HOLD', confidence: 0.58, trigger_price: 108, walk_away: 91, ma50: 104, ma200: 99, atr: 2.4, ...extra })
const history = [night('2026-11-30', 103), night('2026-12-01', 97, { trigger_price: 110, walk_away: 90 }), night('2026-12-02', 101)]

/** /dev/infographics: all seven templates from the golden sample, with made-up nights. Use the theme switch for dark. */
export default function DevInfographics() {
  const slides = parseInfographics(Object.values(files)[0])?.sections
  const data = { history, date: '2026-12-02', notes: trendNotes(history, '2026-12-02') }
  if (!slides) return <p>The golden sample is not available.</p>
  return (
    <div className="space-y-4">
      {PROFESSOR_SECTIONS.map(({ id }) => slides[id] && (
        <section key={id} className="rounded-2xl p-5" style={card}>
          <InfographicSlide id={id} spec={slides[id]!} ticker="DEMO" data={data} words={<p>The Professor's words.</p>} />
        </section>
      ))}
    </div>
  )
}
