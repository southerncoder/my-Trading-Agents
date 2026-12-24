/**
 * An error for a provider that says its allowance is used up, or null for any other message. `pauseMs` tells the health
 * tracker how long to leave it alone: asking again only collects refusals (NewsAPI frees requests every 12 hours,
 * Tavily every month).
 */
export function quotaError(provider, message, pauseMs) {
  return /usage limit|quota|too many requests|rateLimited|\b(402|429|432|433)\b/i.test(String(message ?? ''))
    ? Object.assign(new Error(`${provider} allowance used up: ${message}`), { hard: true, pauseMs })
    : null;
}
