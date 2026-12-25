import Avatar from '@/components/Avatar'
import type { Card, Member } from '@/lib/db/types'
import DueDate from './DueDate'

export default function CardFace({ card, members }: { card: Card; members: Member[] }) {
  const assignee = members.find((member) => member.id === card.assignee_id)
  return (
    <>
      <div className="card-title">{card.title}</div>
      {card.description && <div className="card-description">{card.description}</div>}
      {(card.due_on || assignee) && (
        <div className="card-meta">
          {card.due_on && <DueDate day={card.due_on} isDone={card.is_done} />}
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
