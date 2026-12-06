import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { fetchPlatform, fetchRunStatus } from '../../services/nightly'
import { attentionSummary } from './attention'

/** Shows nothing while the platform is healthy; otherwise one line with a link to the Platform page. */
export function AttentionStrip() {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    Promise.allSettled([fetchRunStatus(), fetchPlatform()]).then(([run, plat]) => {
      if (!live) return
      const lines = run.status === 'fulfilled' ? run.value.status?.lines ?? [] : []
      const services = plat.status === 'fulfilled' ? plat.value.services : []
      setText(attentionSummary(lines, services))
    })
    return () => {
      live = false
    }
  }, [])
  if (!text) return null
  return (
    <Link to="/platform" role="status" className="flex items-center gap-2 rounded-lg p-3 text-sm" style={{ border: '1px solid #B7791F', color: '#B7791F' }}>
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{text}. <span className="underline">Open Platform</span></span>
    </Link>
  )
}
