import test from 'node:test'
import assert from 'node:assert/strict'
import { INITIAL_STAR_PROMPT, STAR_SNOOZE_MS, answerStarPrompt, recordActiveDay, shouldAskForStar } from '../../src/utils/starPrompt.mjs'

const used = days => Array.from({ length: days }, (_, i) => `2026-01-${i + 1}`).reduce(recordActiveDay, INITIAL_STAR_PROMPT)
const now = 1_800_000_000_000

test('counts each day once', () => {
  const once = recordActiveDay(INITIAL_STAR_PROMPT, '2026-01-01')
  assert.equal(recordActiveDay(once, '2026-01-01'), once)
  assert.equal(once.days, 1)
})

test('waits until the app has really been used', () => {
  assert.equal(shouldAskForStar(used(6), { now, noteCount: 50 }), false)
  assert.equal(shouldAskForStar(used(7), { now, noteCount: 9 }), false)
  assert.equal(shouldAskForStar(used(7), { now, noteCount: 10 }), true)
})

test('later asks once more after 30 days, then never', () => {
  const later = answerStarPrompt(used(7), 'later', now)
  assert.equal(shouldAskForStar(later, { now: now + STAR_SNOOZE_MS - 1, noteCount: 50 }), false)
  const again = now + STAR_SNOOZE_MS
  assert.equal(shouldAskForStar(later, { now: again, noteCount: 50 }), true)
  assert.equal(answerStarPrompt(later, 'later', again).done, true)
})

test('starring or closing ends it', () => {
  for (const choice of ['star', 'close']) assert.equal(answerStarPrompt(used(9), choice, now).done, true)
})
