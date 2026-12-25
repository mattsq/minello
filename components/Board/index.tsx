'use client'

import { useMemo, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  closestCorners,
  pointerWithin,
  useSensor,
  useSensors,
  type Active,
  type CollisionDetection,
  type Over,
} from '@dnd-kit/core'
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import AddForm from '@/components/AddForm'
import CardDialog from '@/components/Cards/CardDialog'
import CardFace from '@/components/Cards/CardFace'
import EditableTitle from '@/components/EditableTitle'
import ListColumn from '@/components/Lists/ListColumn'
import NoAccess from '@/components/NoAccess'
import type { BoardData, Card, ChecklistItem } from '@/lib/db/types'
import { useBoard } from '@/lib/hooks/useBoard'
import { useHideFinished } from '@/lib/hooks/useHideFinished'
import { useOpenCard } from '@/lib/hooks/useOpenCard'
import { ReadOnlyContext } from '@/lib/hooks/useReadOnly'
import { byPosition } from '@/lib/positions'

/** The card being dragged, and where it would go in another list. */
interface Drag {
  cardId: string
  target: { listId: string; index: number } | null
}

/** When a saved copy was made, such as "25 December at 14:05". */
function formatMoment(time: number): string {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' }).format(time)
}

interface BoardProps {
  initialBoard: BoardData
  /** Set when `initialBoard` is a copy saved on this device: when it was made. */
  savedAt?: number
}

export default function Board({ initialBoard, savedAt }: BoardProps) {
  const state = useBoard(initialBoard, savedAt !== undefined)
  if (state.isGone) return <NoAccess boardId={initialBoard.id} />
  return (
    <ReadOnlyContext value={state.status === 'Offline'}>
      <BoardView {...state} savedAt={savedAt} />
    </ReadOnlyContext>
  )
}

type BoardViewProps = ReturnType<typeof useBoard> & Pick<BoardProps, 'savedAt'>

function BoardView({ board, status, error, dismissError, savedAt, ...actions }: BoardViewProps) {
  const { openCardId, openCard, closeCard, setHasEdits } = useOpenCard()
  const [hideFinished, setHideFinished] = useHideFinished()
  const [drag, setDrag] = useState<Drag | null>(null)

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    // Press and hold to drag, so that a swipe still scrolls.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      // Enter is left out of "start" because it opens the card.
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    })
  )

  const lists = useMemo(() => [...board.lists].sort(byPosition), [board.lists])
  const draggedCard = board.cards.find((card) => card.id === drag?.cardId)

  const finishedCount = board.cards.filter((card) => card.is_done).length

  const checklists = useMemo(() => {
    const byCard = new Map<string, ChecklistItem[]>()
    const inOrder = [...board.checklistItems].sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || (a.id < b.id ? -1 : 1)
    )
    for (const item of inOrder) {
      byCard.set(item.card_id, [...(byCard.get(item.card_id) ?? []), item])
    }
    return byCard
  }, [board.checklistItems])

  // The cards of each list in order, with a dragged card shown in the list it is over.
  const columns = useMemo(() => {
    const byList = new Map<string, Card[]>(lists.map((list) => [list.id, []]))
    for (const card of [...board.cards].sort(byPosition)) {
      if (!hideFinished || !card.is_done) byList.get(card.list_id)?.push(card)
    }

    const target = drag?.target
    if (target && draggedCard && byList.has(target.listId)) {
      const from = byList.get(draggedCard.list_id)
      from?.splice(from.indexOf(draggedCard), 1)
      byList.get(target.listId)!.splice(target.index, 0, draggedCard)
    }
    return byList
  }, [lists, board.cards, hideFinished, drag, draggedCard])

  const listIdOf = (id: string) =>
    columns.has(id)
      ? id
      : lists.find((list) => columns.get(list.id)!.some((card) => card.id === id))?.id

  // Prefer the card under the pointer, then the nearest card in the list under it.
  const detectCollisions: CollisionDetection = (args) => {
    const under = pointerWithin(args)
    if (under.length === 0) return closestCorners(args)
    const cards = under.filter(({ id }) => !columns.has(String(id)))
    if (cards.length > 0) return cards

    const inList = columns.get(String(under[0].id)) ?? []
    const nearest = closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter(({ id }) =>
        inList.some((card) => card.id === id)
      ),
    })
    return nearest.length > 0 ? nearest : under
  }

  function handleDragOver({ active, over }: { active: Active; over: Over | null }) {
    if (!over) return
    const cardId = String(active.id)
    const overId = String(over.id)
    const listId = listIdOf(overId)
    // Within one list, the sortable context previews the new order by itself.
    if (!listId || listId === listIdOf(cardId)) return

    const cards = columns.get(listId)!
    const overIndex = cards.findIndex((card) => card.id === overId)
    const top = active.rect.current.translated?.top ?? 0
    const isBelow = top > over.rect.top + over.rect.height / 2
    const index = overIndex === -1 ? cards.length : overIndex + (isBelow ? 1 : 0)
    setDrag({ cardId, target: { listId, index } })
  }

  function handleDragEnd({ active, over }: { active: Active; over: Over | null }) {
    setDrag(null)
    const cardId = String(active.id)
    const listId = listIdOf(cardId)
    const card = board.cards.find(({ id }) => id === cardId)
    if (!over || !listId || !card) return

    const before = columns.get(listId)!.map(({ id }) => id)
    const from = before.indexOf(cardId)
    const to = before.indexOf(String(over.id))
    const after = to === -1 ? before : arrayMove(before, from, to)
    if (listId === card.list_id && after.indexOf(cardId) === from) return

    void actions.moveCard(cardId, listId, after[after.indexOf(cardId) + 1] ?? null)
  }

  function deleteList(id: string, name: string) {
    // Counts hidden cards too
    const count = board.cards.filter((card) => card.list_id === id).length
    const cards = count === 1 ? ' and its card' : count > 1 ? ` and its ${count} cards` : ''
    if (window.confirm(`Delete the list "${name}"${cards}?`)) void actions.deleteList(id)
  }

  return (
    <div className="board">
      <div className="board-header">
        <EditableTitle as="h1" label="Board" value={board.name} onSave={actions.renameBoard} />
        {finishedCount > 0 && (
          <button
            type="button"
            className="quiet hide-finished"
            aria-pressed={hideFinished}
            onClick={() => setHideFinished(!hideFinished)}
          >
            {hideFinished ? `Show ${finishedCount} finished` : 'Hide finished'}
          </button>
        )}
        <span className="status" data-status={status} role="status">
          {status}
        </span>
      </div>

      {status === 'Offline' && (
        <p className="notice board-notice">
          You are offline.
          {savedAt !== undefined && ` This is the board as it was on ${formatMoment(savedAt)}.`} You
          can look, but not change anything until you are connected.
        </p>
      )}

      {error && (
        <p className="notice error board-notice" role="alert">
          {error}
          <button type="button" className="quiet" aria-label="Dismiss" onClick={dismissError}>
            ×
          </button>
        </p>
      )}

      <DndContext
        id="board"
        sensors={sensors}
        collisionDetection={detectCollisions}
        onDragStart={({ active }) => setDrag({ cardId: String(active.id), target: null })}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDrag(null)}
      >
        <div className="lists">
          {lists.map((list) => (
            <ListColumn
              key={list.id}
              list={list}
              cards={columns.get(list.id)!}
              members={board.members}
              checklists={checklists}
              onRename={(name) => actions.renameList(list.id, name)}
              onDelete={() => deleteList(list.id, list.name)}
              onAddCard={(title) => actions.addCard(list.id, title)}
              onSetCardDone={actions.setCardDone}
              onOpenCard={openCard}
            />
          ))}
          <AddForm
            prompt="Add a list"
            label="List name"
            className="list new-list"
            onAdd={actions.addList}
          />
        </div>
        <DragOverlay>
          {draggedCard && (
            <div className="card overlay" data-done={draggedCard.is_done || undefined}>
              <span className="card-check">
                <input type="checkbox" checked={draggedCard.is_done} readOnly />
              </span>
              <div className="card-body">
                <CardFace
                  card={draggedCard}
                  members={board.members}
                  checklist={checklists.get(draggedCard.id)}
                />
              </div>
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {openCardId && (
        <CardDialog
          key={openCardId}
          card={board.cards.find((card) => card.id === openCardId)}
          lists={lists}
          members={board.members}
          error={error}
          checklist={checklists.get(openCardId) ?? []}
          checklistActions={{
            onAdd: (text) => actions.addChecklistItem(openCardId, text),
            onSetDone: actions.setChecklistItemDone,
            onDelete: actions.deleteChecklistItem,
          }}
          onSave={(edits) => actions.saveCard(openCardId, edits)}
          onDelete={() => actions.deleteCard(openCardId)}
          onEditsChange={setHasEdits}
          onClose={closeCard}
        />
      )}
    </div>
  )
}
