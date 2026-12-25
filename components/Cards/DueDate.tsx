'use client'

import { formatDay, urgencyOf } from '@/lib/dates'
import { useToday } from '@/lib/hooks/useToday'

/** Says when a card is due. Unfinished cards stand out when they are overdue or due today. */
export default function DueDate({ day, isDone }: { day: string; isDone: boolean }) {
  const today = useToday()
  const urgency = today && !isDone ? urgencyOf(day, today) : 'later'
  const text = {
    overdue: `Overdue · ${formatDay(day)}`,
    today: 'Today',
    tomorrow: 'Tomorrow',
    later: `Due ${formatDay(day)}`,
  }[urgency]

  return (
    <span className="due" data-urgency={urgency} title={formatDay(day)}>
      {text}
    </span>
  )
}
