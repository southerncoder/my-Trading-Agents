export const TREND_CONCEPT = 'reading a price chart';

export const trendTask = (notes: string[]) =>
  `TREND NOTES (numbered, computed from history):\n${notes.map((n, i) => `${i}. ${n}`).join('\n')}\nCONCEPT: this slide teaches ${TREND_CONCEPT}. Pick a weather forecast for where this stock's story stands. For each note write a short caption in words (no digits) restating what it means for a beginner; note_index is the number shown before the note. QUIZ TOPIC: how to read one of these notes.`;
