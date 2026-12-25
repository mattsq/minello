'use client'

import { useEffect, useRef, useState } from 'react'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import AddForm from '@/components/AddForm'
import EditableTitle from '@/components/EditableTitle'
import Menu from '@/components/Menu'
import SortableCard from '@/components/Cards/SortableCard'
import type { Card, ChecklistItem, List, Member } from '@/lib/db/types'
import { useReadOnly } from '@/lib/hooks/useReadOnly'

interface ListColumnProps {
  list: List
  cards: Card[]
  members: Member[]
  /** Checklist items by card id. */
  checklists: Map<string, ChecklistItem[]>
  onRename: (name: string) => Promise<boolean>
  onDelete: () => void
  /** Missing when the list is already the first one. */
  onMoveLeft?: () => void
  /** Missing when the list is already the last one. */
  onMoveRight?: () => void
  /** Returns the new card's id, or null if it could not be added. */
  onAddCard: (title: string) => Promise<string | null>
  onSetCardDone: (id: string, isDone: boolean) => void
  onOpenCard: (id: string) => void
}

export default function ListColumn({
  list,
  cards,
  members,
  checklists,
  onRename,
  onDelete,
  onMoveLeft,
  onMoveRight,
  onAddCard,
  onSetCardDone,
  onOpenCard,
}: ListColumnProps) {
  const isReadOnly = useReadOnly()
  // Also makes the list a place to drop cards.
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: list.id,
    disabled: isReadOnly,
  })
  const cardsElement = useRef<HTMLDivElement>(null)
  const [newCardId, setNewCardId] = useState<string | null>(null)

  useEffect(() => {
    if (!newCardId) return
    const index = cards.findIndex((card) => card.id === newCardId)
    cardsElement.current?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    // Only when a card was added, not whenever the cards change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newCardId])

  /** Starts a drag from the header, except in the name field, where dragging selects text. */
  const startDrag = (event: React.MouseEvent | React.TouchEvent) => {
    if (event.target instanceof HTMLInputElement) return
    const name = event.type === 'mousedown' ? 'onMouseDown' : 'onTouchStart'
    listeners?.[name]?.(event)
  }

  return (
    <section
      ref={setNodeRef}
      className="list"
      aria-label={list.name}
      data-dragging={isDragging || undefined}
      data-testid="list"
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {/* Keyboards and screen readers move a list from its menu instead. */}
      <div className="list-header" onMouseDown={startDrag} onTouchStart={startDrag}>
        <EditableTitle as="h2" label="List" value={list.name} onSave={onRename} />
        {!isReadOnly && (
          <Menu label={`Options for list ${list.name}`}>
            <button type="button" disabled={!onMoveLeft} onClick={onMoveLeft}>
              Move left
            </button>
            <button type="button" disabled={!onMoveRight} onClick={onMoveRight}>
              Move right
            </button>
            <button type="button" className="danger" onClick={onDelete}>
              Delete list
            </button>
          </Menu>
        )}
      </div>
      <div ref={cardsElement} className="list-cards">
        <SortableContext
          items={cards.map((card) => card.id)}
          strategy={verticalListSortingStrategy}
        >
          {cards.map((card) => (
            <SortableCard
              key={card.id}
              card={card}
              members={members}
              checklist={checklists.get(card.id)}
              onSetDone={(isDone) => onSetCardDone(card.id, isDone)}
              onOpen={() => onOpenCard(card.id)}
            />
          ))}
        </SortableContext>
      </div>
      <AddForm
        prompt="Add a card"
        label="Card title"
        maxLength={500}
        keepOpen
        onAdd={async (title) => {
          const id = await onAddCard(title)
          setNewCardId(id)
          return id !== null
        }}
      />
    </section>
  )
}
