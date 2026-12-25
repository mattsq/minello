import Avatar from '@/components/Avatar'
import type { Card, ChecklistItem, Member } from '@/lib/db/types'
import DueDate from './DueDate'

interface CardFaceProps {
  card: Card
  members: Member[]
  checklist?: ChecklistItem[]
}

export default function CardFace({ card, members, checklist = [] }: CardFaceProps) {
  const assignee = members.find((member) => member.id === card.assignee_id)
  return (
    <>
      <div className="card-title">{card.title}</div>
      {card.description && <div className="card-description">{card.description}</div>}
      {(card.due_on || assignee || checklist.length > 0) && (
        <div className="card-meta">
          {card.due_on && <DueDate day={card.due_on} isDone={card.is_done} />}
          {checklist.length > 0 && (
            <span data-testid="checklist-progress">
              {checklist.filter((item) => item.is_done).length}/{checklist.length} done
            </span>
          )}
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
