import { Link } from 'react-router-dom'
import { jumpTo } from './jump'
import { linkSegments, type InsightLink } from './links'

const style = { color: 'var(--color-primary, #2563eb)' }
const cls = 'underline decoration-dotted underline-offset-2'

/** Model-written text whose named things link to the numbers behind them: "#id" jumps within the page, anything else is a route. Only the first mention of each is linked. */
export function InsightText({ text, links }: { text: string; links?: InsightLink[] }) {
  if (!links?.length) return <>{text}</>
  return (
    <>
      {linkSegments(text, links, { firstOnly: true }).map((s, i) =>
        !s.href ? (
          <span key={i}>{s.text}</span>
        ) : s.href.startsWith('#') ? (
          <a
            key={i}
            href={s.href}
            className={cls}
            style={style}
            onClick={(e) => {
              if (jumpTo(s.href!.slice(1))) e.preventDefault()
            }}
          >
            {s.text}
          </a>
        ) : (
          <Link key={i} to={s.href} className={cls} style={style}>{s.text}</Link>
        ),
      )}
    </>
  )
}
