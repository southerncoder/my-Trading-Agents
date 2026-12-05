import { Link } from 'react-router-dom'
import { linkSegments, type InsightLink } from '../insight/links'
import { boldParts, mdBlocks } from './helpers'

function Linked({ text, links }: { text: string; links?: InsightLink[] }) {
  if (!links?.length) return <>{text}</>
  return (
    <>
      {linkSegments(text, links).map((s, i) =>
        !s.href ? <span key={i}>{s.text}</span>
          : s.href.startsWith('#') ? <a key={i} href={s.href} className="underline decoration-dotted underline-offset-2" style={{ color: 'var(--color-primary, #2563eb)' }}>{s.text}</a>
          : <Link key={i} to={s.href} className="underline decoration-dotted underline-offset-2" style={{ color: 'var(--color-primary, #2563eb)' }}>{s.text}</Link>,
      )}
    </>
  )
}

function Inline({ text, links }: { text: string; links?: InsightLink[] }) {
  return (
    <>
      {boldParts(text.replace(/^_(.*)_$/, '$1')).map((part, i) => (i % 2 ? <strong key={i}><Linked text={part} links={links} /></strong> : <Linked key={i} text={part} links={links} />))}
    </>
  )
}

/** Renders the review's Markdown subset as plain React elements (never as HTML). */
export function Markdown({ text, links }: { text: string; links?: InsightLink[] }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      {mdBlocks(text).map((b, i) => {
        if (b.type === 'h') return b.level <= 2 ? <h2 key={i} className="section-title pt-2"><Inline text={b.text} /></h2> : <h3 key={i} className="font-semibold"><Inline text={b.text} /></h3>
        if (b.type === 'ul') return <ul key={i} className="list-disc space-y-1 pl-5">{b.items.map((it, j) => <li key={j}><Inline text={it} links={links} /></li>)}</ul>
        if (b.type === 'table')
          return (
            <div key={i} className="overflow-x-auto">
              <table className="data-table w-full text-sm">
                <thead><tr>{b.head.map((c, j) => <th key={j} className="px-2 py-1 text-left font-medium">{c}</th>)}</tr></thead>
                <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} className="px-2 py-1">{c}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )
        return <p key={i}><Inline text={b.text} links={links} /></p>
      })}
    </div>
  )
}
