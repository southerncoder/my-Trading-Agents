/** How far a reader is into a three-panel story: panel one, panel two with the question, then the answer panel. */
export type StoryStep = 0 | 1 | 2

export interface StoryView {
  /** Panels on screen. */
  panels: 1 | 2 | 3
  /** The "what happens next?" question is showing and waiting. */
  asking: boolean
  /** The last panel and its real number are showing. */
  proven: boolean
}

export const storyView = (step: StoryStep): StoryView => ({ panels: (step + 1) as 1 | 2 | 3, asking: step === 1, proven: step === 2 })

/** Next goes from panel one to two; the question is answered, not skipped, to reach the last panel. */
export const afterNext = (step: StoryStep): StoryStep => (step === 0 ? 1 : step)
export const afterAnswer = (step: StoryStep): StoryStep => (step === 1 ? 2 : step)
