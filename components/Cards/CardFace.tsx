import Avatar from '@/components/Avatar'
import type { Card, Member } from '@/lib/db/types'

/** Shows a stored date such as "2026-12-31" without shifting it between time zones. */
export function formatDay(day: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`))
}

export default function CardFace({ card, members }: { card: Card; members: Member[] }) {
  const assignee = members.find((member) => member.id === card.assignee_id)
  return (
    <>
      <div className="card-title">{card.title}</div>
      {card.description && <div className="card-description">{card.description}</div>}
      {(card.due_on || assignee) && (
        <div className="card-meta">
          {card.due_on && <span>Due {formatDay(card.due_on)}</span>}
          {assignee && (
            <span className="person" title={assignee.email}>
              <Avatar member={assignee} />
              <span className="person-name">{assignee.name}</span>
            </span>
          )}
        </div>
      )}
    </>
  )
}
