// Days are plain dates such as "2026-12-31", with no time zone.

/** Today where this browser is. */
export function localToday(): string {
  const now = new Date()
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Shows a day such as "31 Dec 2026" without shifting it between time zones. */
export function formatDay(day: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`))
}

export type Urgency = 'overdue' | 'today' | 'tomorrow' | 'later'

export function urgencyOf(day: string, today: string): Urgency {
  const daysLeft = Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000)
  if (daysLeft < 0) return 'overdue'
  if (daysLeft === 0) return 'today'
  return daysLeft === 1 ? 'tomorrow' : 'later'
}
