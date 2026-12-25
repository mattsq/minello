'use client'

import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import AddForm from '@/components/AddForm'
import EditableTitle from '@/components/EditableTitle'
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
  onAddCard: (title: string) => Promise<boolean>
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
  onAddCard,
  onSetCardDone,
  onOpenCard,
}: ListColumnProps) {
  const isReadOnly = useReadOnly()
  const { setNodeRef } = useDroppable({ id: list.id })

  return (
    <section ref={setNodeRef} className="list" aria-label={list.name} data-testid="list">
      <div className="list-header">
        <EditableTitle as="h2" label="List" value={list.name} onSave={onRename} />
        {!isReadOnly && (
          <button
            type="button"
            className="quiet"
            aria-label={`Delete list ${list.name}`}
            onClick={onDelete}
          >
            ×
          </button>
        )}
      </div>
      <div className="list-cards">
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
      <AddForm prompt="Add a card" label="Card title" maxLength={500} keepOpen onAdd={onAddCard} />
    </section>
  )
}
