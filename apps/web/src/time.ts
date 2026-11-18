import { useEffect, useState } from 'react'

const timeZone = 'Asia/Tokyo'
const relative = new Intl.RelativeTimeFormat('ja', { numeric: 'auto' })
const sameYear = new Intl.DateTimeFormat('ja-JP', {
  timeZone,
  month: 'numeric',
  day: 'numeric',
})
const otherYear = new Intl.DateTimeFormat('ja-JP', {
  timeZone,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
})
const full = new Intl.DateTimeFormat('ja-JP', {
  timeZone,
  dateStyle: 'medium',
  timeStyle: 'short',
})
const yearOf = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric' })

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function relativeTime(at: number, now: number) {
  const diff = now - at
  if (diff < MINUTE) return 'たった今'
  if (diff < HOUR) return relative.format(-Math.floor(diff / MINUTE), 'minute')
  if (diff < DAY) return relative.format(-Math.floor(diff / HOUR), 'hour')
  if (diff < 7 * DAY) return relative.format(-Math.floor(diff / DAY), 'day')
  return yearOf.format(at) === yearOf.format(now)
    ? sameYear.format(at)
    : otherYear.format(at)
}

export function fullTime(at: number) {
  return full.format(at)
}

export function useNow(intervalMs = MINUTE) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}

const dayKeyFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const dayOfWeek = new Intl.DateTimeFormat('ja-JP', {
  timeZone,
  month: 'long',
  day: 'numeric',
  weekday: 'short',
})
const dayOfWeekWithYear = new Intl.DateTimeFormat('ja-JP', {
  timeZone,
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
})
const clock = new Intl.DateTimeFormat('ja-JP', {
  timeZone,
  hour: '2-digit',
  minute: '2-digit',
})

export function dayKey(at: number) {
  return dayKeyFormat.format(at)
}

export function dayLabel(at: number, now: number) {
  const key = dayKey(at)
  if (key === dayKey(now)) return '今日'
  if (key === dayKey(now - DAY)) return '昨日'
  return yearOf.format(at) === yearOf.format(now)
    ? dayOfWeek.format(at)
    : dayOfWeekWithYear.format(at)
}

export function clockTime(at: number) {
  return clock.format(at)
}
