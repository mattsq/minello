'use client'

import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Card, ChecklistItem, Member } from '@/lib/db/types'
import { useReadOnly } from '@/lib/hooks/useReadOnly'
import CardFace from './CardFace'

interface SortableCardProps {
  card: Card
  members: Member[]
  checklist?: ChecklistItem[]
  onSetDone: (isDone: boolean) => void
  onOpen: () => void
}

export default function SortableCard({ card, members, checklist, onSetDone, onOpen }: SortableCardProps) {
  const isReadOnly = useReadOnly()
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: card.id, disabled: isReadOnly })
  const { onKeyDown: onDragKey, ...pointerListeners } = listeners ?? {}

  return (
    <div
      ref={setNodeRef}
      className="card"
      data-dragging={isDragging || undefined}
      data-done={card.is_done || undefined}
      data-testid="card"
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...pointerListeners}
    >
      <label className="card-check">
        <input
          type="checkbox"
          aria-label={`Finished: ${card.title}`}
          disabled={isReadOnly}
          checked={card.is_done}
          onChange={(event) => onSetDone(event.target.checked)}
        />
      </label>
      <div
        ref={setActivatorNodeRef}
        className="card-body"
        {...attributes}
        // A card that cannot be dragged can still be opened.
        aria-disabled={undefined}
        style={{ cursor: isReadOnly ? 'pointer' : undefined }}
        onClick={onOpen}
        onKeyDown={(event) => {
          // Enter opens the card. Space picks it up, which dnd-kit handles.
          if (event.key === 'Enter' && !isDragging) {
            event.preventDefault()
            onOpen()
          } else {
            onDragKey?.(event)
          }
        }}
      >
        <CardFace card={card} members={members} checklist={checklist} />
      </div>
    </div>
  )
}
