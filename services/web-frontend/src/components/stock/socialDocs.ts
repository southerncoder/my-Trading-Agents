/** Tidies the "Around the web" list: posts SentiSense counted but whose text we could not read go aside. */

const UNREADABLE = /\(text not available\)\s*$/i

export function splitDocs<T extends { title: string }>(docs: T[]): { readable: T[]; unreadable: T[] } {
  const readable: T[] = []
  const unreadable: T[] = []
  for (const d of docs) (UNREADABLE.test(d.title) ? unreadable : readable).push(d)
  return { readable, unreadable }
}
