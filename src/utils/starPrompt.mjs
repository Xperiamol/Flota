/**
 * 「给 Flota 点个 Star」的提示时机。只在用熟了之后出现，最多两次：
 * 点了按钮或关闭就不再出现，选「以后再说」30 天后再问一次。
 */
export const STAR_MIN_ACTIVE_DAYS = 7
export const STAR_MIN_NOTES = 10
export const STAR_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000

export const INITIAL_STAR_PROMPT = { days: 0, lastDay: '', snoozedAt: 0, done: false }

/** 每个使用过的自然日记一次 */
export function recordActiveDay(state, day) {
  if (state.done || state.lastDay === day) return state
  return { ...state, days: state.days + 1, lastDay: day }
}

export function shouldAskForStar(state, { now, noteCount }) {
  if (state.done || state.days < STAR_MIN_ACTIVE_DAYS || noteCount < STAR_MIN_NOTES) return false
  return !state.snoozedAt || now - state.snoozedAt >= STAR_SNOOZE_MS
}

/** @param {'star' | 'later' | 'close'} choice */
export function answerStarPrompt(state, choice, now) {
  if (choice === 'later' && !state.snoozedAt) return { ...state, snoozedAt: now }
  return { ...state, done: true }
}
