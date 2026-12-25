'use client'

import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Card, Member } from '@/lib/db/types'
import { useReadOnly } from '@/lib/hooks/useReadOnly'
import CardFace from './CardFace'

interface SortableCardProps {
  card: Card
  members: Member[]
  onOpen: () => void
}

export default function SortableCard({ card, members, onOpen }: SortableCardProps) {
  const isReadOnly = useReadOnly()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    disabled: isReadOnly,
  })

  return (
    <div
      ref={setNodeRef}
      className="card"
      data-dragging={isDragging || undefined}
      data-testid="card"
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        cursor: isReadOnly ? 'pointer' : undefined,
      }}
      {...attributes}
      // A card that cannot be dragged can still be opened.
      aria-disabled={undefined}
      {...listeners}
      onClick={onOpen}
      onKeyDown={(event) => {
        // Enter opens the card. Space picks it up, which dnd-kit handles.
        if (event.key === 'Enter' && !isDragging) {
          event.preventDefault()
          onOpen()
        } else {
          listeners?.onKeyDown?.(event)
        }
      }}
    >
      <CardFace card={card} members={members} />
    </div>
  )
}
