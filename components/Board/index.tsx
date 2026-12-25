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
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import AddForm from '@/components/AddForm'
import CardDialog from '@/components/Cards/CardDialog'
import CardFace from '@/components/Cards/CardFace'
import EditableTitle from '@/components/EditableTitle'
import ListColumn from '@/components/Lists/ListColumn'
import NoAccess from '@/components/NoAccess'
import { useOfferUndo } from '@/components/Undo'
import type { BoardData, Card } from '@/lib/db/types'
import { useBoard } from '@/lib/hooks/useBoard'
import { byPosition } from '@/lib/positions'
import { matchesSearch } from '@/lib/search'

/** The card being dragged, and where it would go in another list. */
interface Drag {
  cardId: string
  target: { listId: string; index: number } | null
}

export default function Board({ initialBoard }: { initialBoard: BoardData }) {
  const { board, isGone, isConnected, error, dismissError, ...actions } = useBoard(initialBoard)
  const [openCardId, setOpenCardId] = useState<string | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [isListDrag, setIsListDrag] = useState(false)
  const [search, setSearch] = useState('')
  const offerUndo = useOfferUndo()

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

  const allLists = useMemo(() => [...board.lists].sort(byPosition), [board.lists])
  const isSearching = search.trim() !== ''
  const cards = useMemo(
    () => board.cards.filter((card) => matchesSearch(card, search)),
    [board.cards, search]
  )
  // While searching, lists without a match are left out, so that every match is easy to find.
  const lists = useMemo(
    () =>
      isSearching
        ? allLists.filter((list) => cards.some((card) => card.list_id === list.id))
        : allLists,
    [allLists, cards, isSearching]
  )
  const matchCount = lists.reduce(
    (count, list) => count + cards.filter((card) => card.list_id === list.id).length,
    0
  )
  const draggedCard = board.cards.find((card) => card.id === drag?.cardId)

  // The cards of each list in order, with a dragged card shown in the list it is over.
  const columns = useMemo(() => {
    const byList = new Map<string, Card[]>(lists.map((list) => [list.id, []]))
    for (const card of [...cards].sort(byPosition)) byList.get(card.list_id)?.push(card)

    const target = drag?.target
    if (target && draggedCard && byList.has(target.listId)) {
      const from = byList.get(draggedCard.list_id)
      from?.splice(from.indexOf(draggedCard), 1)
      byList.get(target.listId)!.splice(target.index, 0, draggedCard)
    }
    return byList
  }, [lists, cards, drag, draggedCard])

  const listIdOf = (id: string) =>
    columns.has(id)
      ? id
      : lists.find((list) => columns.get(list.id)!.some((card) => card.id === id))?.id

  // Prefer the card under the pointer, then the nearest card in the list under it.
  const detectCollisions: CollisionDetection = (args) => {
    if (columns.has(String(args.active.id))) {
      return closestCenter({
        ...args,
        droppableContainers: args.droppableContainers.filter(({ id }) => columns.has(String(id))),
      })
    }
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
    if (!over || columns.has(String(active.id))) return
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
    if (columns.has(String(active.id))) {
      if (over) moveListTo(String(active.id), lists.findIndex((list) => list.id === over.id))
      return
    }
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

  /** Moves a list to a place among the lists on screen. */
  function moveListTo(id: string, to: number) {
    const ids = lists.map((list) => list.id)
    const from = ids.indexOf(id)
    if (to < 0 || to >= ids.length || to === from) return
    void actions.moveList(id, arrayMove(ids, from, to)[to + 1] ?? null)
  }

  async function deleteItem(type: 'list' | 'card', id: string, description: string) {
    const trashId = await actions.deleteItem(type, id)
    if (trashId) offerUndo(`Deleted ${description}.`, () => actions.restore(trashId))
    return trashId !== null
  }

  function deleteList(id: string, name: string) {
    const count = board.cards.filter((card) => card.list_id === id).length
    const contents = count === 1 ? ' and its card' : count > 1 ? ` and its ${count} cards` : ''
    void deleteItem('list', id, `the list "${name}"${contents}`)
  }

  async function addCard(listId: string, title: string) {
    const id = await actions.addCard(listId, title)
    // The new card may not match the search, and it would seem to have vanished.
    if (id) setSearch('')
    return id
  }

  if (isGone) return <NoAccess />

  return (
    <div className="board">
      <div className="board-header">
        <EditableTitle as="h1" label="Board" value={board.name} onSave={actions.renameBoard} />
        <input
          type="search"
          className="search"
          aria-label="Search cards"
          placeholder="Search cards"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <span className="status" data-connected={isConnected} role="status">
          {isConnected ? 'Live' : 'Connecting…'}
        </span>
      </div>

      {error && (
        <p className="notice error board-error" role="alert">
          {error}
          <button type="button" className="quiet" aria-label="Dismiss" onClick={dismissError}>
            ×
          </button>
        </p>
      )}

      <p className="search-result" role="status">
        {isSearching &&
          (matchCount === 0
            ? 'No cards match your search.'
            : `${matchCount} ${matchCount === 1 ? 'card matches' : 'cards match'} your search.`)}
      </p>

      <DndContext
        id="board"
        sensors={sensors}
        collisionDetection={detectCollisions}
        onDragStart={({ active }) => {
          const isList = columns.has(String(active.id))
          setIsListDrag(isList)
          if (!isList) setDrag({ cardId: String(active.id), target: null })
        }}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDrag(null)}
      >
        <div className="lists">
          <SortableContext
            items={lists.map((list) => list.id)}
            strategy={horizontalListSortingStrategy}
          >
            {lists.map((list, index) => (
              <ListColumn
                key={list.id}
                list={list}
                cards={columns.get(list.id)!}
                members={board.members}
                onRename={(name) => actions.renameList(list.id, name)}
                onDelete={() => deleteList(list.id, list.name)}
                onMoveLeft={index > 0 ? () => moveListTo(list.id, index - 1) : undefined}
                onMoveRight={
                  index < lists.length - 1 ? () => moveListTo(list.id, index + 1) : undefined
                }
                onAddCard={(title) => addCard(list.id, title)}
                onOpenCard={setOpenCardId}
              />
            ))}
          </SortableContext>
          {!isSearching && (
            <AddForm
              prompt="Add a list"
              label="List name"
              className="list new-list"
              onAdd={actions.addList}
            />
          )}
        </div>
        {/* A list moves by itself. The overlay's drop animation would hide it for a moment. */}
        <DragOverlay dropAnimation={isListDrag ? null : undefined}>
          {draggedCard && (
            <div className="card overlay">
              <CardFace card={draggedCard} members={board.members} />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {openCardId && (
        <CardDialog
          key={openCardId}
          card={board.cards.find((card) => card.id === openCardId)}
          lists={allLists}
          members={board.members}
          error={error}
          onSave={(edits) => actions.saveCard(openCardId, edits)}
          onDelete={() => {
            const title = board.cards.find((card) => card.id === openCardId)?.title
            return deleteItem('card', openCardId, `the card "${title}"`)
          }}
          onClose={() => setOpenCardId(null)}
        />
      )}
    </div>
  )
}
