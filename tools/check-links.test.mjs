import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findUnlinked, payloadOf } from './check-links.mjs'

test('a page where everything links is clean', () => {
  const extras = { alerts: { flags: [{ title: '8-K', url: 'https://www.sec.gov/x' }] }, properties: { form: '10-K', url: 'https://www.sec.gov/y' } }
  const media = { articles: [{ title: 'a', url: 'https://a.test/1' }], social: { docs: [], stories: [{ title: 's', url: 'https://b.test/2' }] }, traders: { posts: [{ user: 'u', url: 'https://c.test/3' }] } }
  assert.deepEqual(findUnlinked(extras, media), [])
})

test('names every flag, headline, story and post that has no usable link', () => {
  const extras = { alerts: { flags: [{ title: 'Officer leaving', url: null }] } }
  const media = { articles: [{ title: 'Headline' }], social: { stories: [{ title: 'Story', url: 'javascript:alert(1)' }] }, traders: { posts: [{ user: 'bob', url: '' }] } }
  const bad = findUnlinked(extras, media)
  assert.equal(bad.length, 4)
  assert.match(bad.join('\n'), /flag: Officer leaving/)
  assert.match(bad.join('\n'), /headline: Headline/)
  assert.match(bad.join('\n'), /story: Story/)
  assert.match(bad.join('\n'), /trader post: @bob/)
})

test('missing sections are fine, not failures', () => {
  assert.deepEqual(findUnlinked(null, undefined), [])
  assert.deepEqual(findUnlinked({ alerts: null }, { social: null, traders: null }), [])
})
test('an API failure is a failure, never a clean page with nothing to check', () => {
  assert.throws(() => payloadOf(503, { success: false, error: 'Failed to load' }), /503/)
  assert.throws(() => payloadOf(200, { success: false, error: 'Failed to load' }), /Failed to load/)
  assert.throws(() => payloadOf(200, { success: true }), /no data/)
  assert.throws(() => payloadOf(200, null), /no data/)
  assert.deepEqual(payloadOf(200, { success: true, data: { articles: [] } }), { articles: [] })
})
