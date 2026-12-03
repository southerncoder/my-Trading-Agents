import { describe, expect, it } from 'vitest'
import { splitDocs } from './socialDocs'

const doc = (title: string, url = `https://x.com/${title.length}${Math.random()}`) => ({ title, url, domain: 'x.com' })

describe('splitDocs', () => {
  it('sets aside posts whose text could not be read, keeping the readable ones in order', () => {
    const docs = [doc('Nvidia board must oust jensen huang'), doc('Post on X (text not available)'), doc('Tenet research'), doc('post on x (Text not available)')]
    const { readable, unreadable } = splitDocs(docs)
    expect(readable.map((d) => d.title)).toEqual(['Nvidia board must oust jensen huang', 'Tenet research'])
    expect(unreadable).toHaveLength(2)
  })

  it('keeps a headline that merely mentions the phrase in the middle', () => {
    const { readable, unreadable } = splitDocs([doc('Why text not available errors matter for filings')])
    expect(readable).toHaveLength(1)
    expect(unreadable).toHaveLength(0)
  })

  it('handles an empty list', () => {
    expect(splitDocs([])).toEqual({ readable: [], unreadable: [] })
  })
})
