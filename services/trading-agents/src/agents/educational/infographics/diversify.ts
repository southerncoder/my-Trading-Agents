/** Pure test for two slides making the same point: overlaps of the takeaway words and of the story's words. */

type Minimal = Record<string, unknown>;

/** Words of a sentence, minus the little words that carry no point. */
const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'but', 'if', 'of', 'to', 'in', 'on', 'for', 'with', 'at', 'by', 'is', 'are',
  'it', 'its', 'this', 'that', 'you', 'your', 'we', 'our', 'not', 'no', 'yes', 'what', 'when', 'why', 'how', 'be', 'one', 's', 't']);

export const words = (text: string): Set<string> =>
  new Set(text.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)));

/** The share of the smaller word set the two texts share. */
export const overlap = (a: Set<string>, b: Set<string>): number => {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.min(a.size, b.size);
};

/** How much one slide's point text overlaps another's: headline and takeaway together. */
const pointOverlap = (earlier: Minimal, spec: Minimal): number =>
  overlap(words(`${earlier.headline ?? ''} ${earlier.takeaway ?? ''}`), words(`${spec.headline ?? ''} ${spec.takeaway ?? ''}`));

/** How much one slide's story text overlaps another's: scenes, bubbles and the predict question. */
const storyOverlap = (earlier: Minimal, spec: Minimal): number => {
  const panels = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.flatMap((p) => (typeof p === 'object' && p !== null ? [p.scene ?? '', p.bubble ?? ''] : []))
      : [];
  const predict = (value: Minimal): string => String(value.predict && typeof value.predict === 'object' ? (value.predict as Minimal).question ?? '' : '');
  const earlierStory = (earlier.story ?? {}) as Minimal;
  const specStory = (spec.story ?? {}) as Minimal;
  return overlap(
    words(`${panels(earlierStory.panels).join(' ')} ${predict(earlierStory)}`),
    words(`${panels(specStory.panels).join(' ')} ${predict(specStory)}`),
  );
};

/** Two slides of one night must not make the same point: 60% shared point words or 80% shared story is a repeat. */
export function repeats(earlier: Minimal, spec: Minimal): boolean {
  return pointOverlap(earlier, spec) >= 0.6 || (!!spec.story && !!earlier.story && storyOverlap(earlier, spec) >= 0.8);
}
