import { Link } from 'react-router-dom'
import { jumpTo, jumpWhenReady } from './jump'
import { linkSegments, type InsightLink } from './links'

const style = { color: 'var(--color-primary, #2563eb)' }
const cls = 'underline decoration-dotted underline-offset-2'

/** Model-written text whose named things link to the numbers behind them: "#id" jumps within the page, anything else is a route. Only the first mention of each is linked. */
export function InsightText({ text, links, beforeJump }: { text: string; links?: InsightLink[]; beforeJump?: (id: string) => void }) {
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
              const id = s.href!.slice(1)
              // A page with tabs may need to switch to the target's tab first; the target then appears a moment later.
              if (beforeJump) {
                e.preventDefault()
                beforeJump(id)
                jumpWhenReady(id)
              } else if (jumpTo(id)) e.preventDefault()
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
