'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { fetchBoard } from '@/lib/db/queries'
import type { BoardData, Card, CardEdits, List } from '@/lib/db/types'
import { endPosition, positionBefore } from '@/lib/positions'

type Change<Row extends { [key: string]: unknown }> = RealtimePostgresChangesPayload<Row>

/** Adds the item, or replaces the one with the same id. */
function upsert<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((existing) => existing.id === item.id)
    ? items.map((existing) => (existing.id === item.id ? item : existing))
    : [...items, item]
}

/**
 * Holds a board's state, keeps it in step with other people's changes, and saves ours.
 *
 * Our own changes also come back through Realtime. That is harmless, because applying
 * the same row twice changes nothing, so events are never skipped.
 */
export function useBoard(initial: BoardData) {
  const [supabase] = useState(createClient)
  const [board, setBoard] = useState(initial)
  const [isGone, setIsGone] = useState(false)
  const [isConnected, setIsConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Goes up with every change, so refresh() can tell that what it fetched is out of date.
  const changeCount = useRef(0)
  // Cards that we have moved on screen but not saved yet, with the number of moves waiting.
  const unsavedMoves = useRef(new Map<string, number>())
  const moveQueue = useRef<Promise<void>>(Promise.resolve())
  // The number of list moves that are on screen but not saved yet.
  const unsavedListMoves = useRef(0)
  // Where the database last said the lists are, to go back to when a list move fails.
  const savedListPositions = useRef(new Map<string, number>())

  const change = useCallback((update: (board: BoardData) => BoardData) => {
    changeCount.current += 1
    setBoard(update)
  }, [])

  /** Takes a card row from the database, without undoing something newer on screen. */
  const mergeCard = useCallback((cards: Card[], incoming: Card): Card[] => {
    const current = cards.find((card) => card.id === incoming.id)
    if (current && Date.parse(incoming.updated_at) < Date.parse(current.updated_at)) return cards
    if (current && unsavedMoves.current.has(incoming.id)) {
      const { list_id, position } = current
      return upsert(cards, { ...incoming, list_id, position })
    }
    return upsert(cards, incoming)
  }, [])

  /** Takes a list row from the database, but keeps the order on screen while we are changing it. */
  const mergeList = useCallback((lists: List[], incoming: List): List[] => {
    const current = lists.find((list) => list.id === incoming.id)
    return upsert(
      lists,
      current && unsavedListMoves.current > 0
        ? { ...incoming, position: current.position }
        : incoming
    )
  }, [])

  const boardId = initial.id

  const refresh = useCallback(async () => {
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const countBefore = changeCount.current
        const fresh = await fetchBoard(supabase, boardId)
        if (!fresh) {
          setIsGone(true)
          return
        }
        // Something changed while we were loading, so what we loaded may lack it.
        if (changeCount.current !== countBefore) continue
        setIsGone(false)
        setBoard((previous) => ({
          ...fresh,
          lists: fresh.lists.map((list) =>
            mergeList(previous.lists.filter((l) => l.id === list.id), list)[0]
          ),
          cards: fresh.cards.map((card) =>
            mergeCard(previous.cards.filter((c) => c.id === card.id), card)[0]
          ),
        }))
        return
      }
    } catch (cause) {
      console.error(cause)
      setError('Could not refresh the board. Check your connection.')
    }
  }, [supabase, boardId, mergeCard, mergeList])

  useEffect(() => {
    const onList = ({ new: row }: Change<List>) => {
      if ('id' in row) change((b) => ({ ...b, lists: mergeList(b.lists, row) }))
    }
    // Delete events carry only the id, so they cannot be filtered by board.
    const onListDelete = ({ old }: Change<List>) =>
      change((b) => ({ ...b, lists: b.lists.filter((list) => list.id !== old_id(old)) }))
    // Cards have no board id to filter by. Cards from other boards belong to no list
    // here, so they never appear on screen.
    const onCard = (event: Change<Card>) => {
      if (event.eventType === 'DELETE') {
        change((b) => ({ ...b, cards: b.cards.filter((card) => card.id !== old_id(event.old)) }))
      } else {
        const row = event.new
        change((b) => ({ ...b, cards: mergeCard(b.cards, row) }))
      }
    }
    const old_id = (old: { id?: string } | object) => ('id' in old ? old.id : undefined)

    const schema = 'public'
    const onThisBoard = { schema, table: 'lists', filter: `board_id=eq.${boardId}` }
    const channel = supabase
      .channel(`board-${boardId}-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', ...onThisBoard }, onList)
      .on('postgres_changes', { event: 'UPDATE', ...onThisBoard }, onList)
      .on('postgres_changes', { event: 'DELETE', schema, table: 'lists' }, onListDelete)
      .on('postgres_changes', { event: '*', schema, table: 'cards' }, onCard)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema, table: 'boards', filter: `id=eq.${boardId}` },
        ({ new: row }) => change((b) => ({ ...b, name: row.name }))
      )
      // Somebody undid deleting this board.
      .on(
        'postgres_changes',
        { event: 'INSERT', schema, table: 'boards', filter: `id=eq.${boardId}` },
        () => void refresh()
      )
      .on('postgres_changes', { event: 'DELETE', schema, table: 'boards' }, ({ old }) => {
        if (old.id === boardId) setIsGone(true)
      })
      .subscribe((status) => {
        setIsConnected(status === 'SUBSCRIBED')
        // Catch up on anything that happened before we were listening.
        if (status === 'SUBSCRIBED') void refresh()
      })

    // Phones suspend the connection in the background without always reporting it.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(channel)
    }
  }, [supabase, boardId, change, mergeCard, mergeList, refresh])

  /** Reports a failed save. Returns whether the save worked. */
  function saved(problem: { message: string } | null, action: string): boolean {
    if (!problem) {
      setError(null)
      return true
    }
    console.error(`Could not ${action}:`, problem)
    setError(`Could not ${action}. Please try again.`)
    return false
  }

  async function renameBoard(name: string) {
    const { error } = await supabase.from('boards').update({ name }).eq('id', boardId).select().single()
    if (!saved(error, 'rename the board')) return false
    change((b) => ({ ...b, name }))
    return true
  }

  async function addList(name: string) {
    const { data, error } = await supabase
      .from('lists')
      .insert({ board_id: boardId, name, position: endPosition(board.lists) })
      .select()
      .single()
    if (!saved(error, 'add the list') || !data) return false
    change((b) => ({ ...b, lists: upsert(b.lists, data) }))
    return true
  }

  async function renameList(id: string, name: string) {
    const { data, error } = await supabase
      .from('lists')
      .update({ name })
      .eq('id', id)
      .select()
      .single()
    if (!saved(error, 'rename the list') || !data) return false
    change((b) => ({ ...b, lists: mergeList(b.lists, data) }))
    return true
  }

  /** Moves a list before another list, or to the end. Shown at once, then saved. */
  async function moveList(id: string, beforeId: string | null) {
    const positionsOf = (lists: List[]) => new Map(lists.map((list) => [list.id, list.position]))
    if (unsavedListMoves.current === 0) savedListPositions.current = positionsOf(board.lists)
    unsavedListMoves.current += 1
    change((b) => {
      const position = positionBefore(
        b.lists.filter((list) => list.id !== id),
        beforeId
      )
      return { ...b, lists: b.lists.map((list) => (list.id === id ? { ...list, position } : list)) }
    })

    const save = moveQueue.current.then(async () => {
      const { data, error } = await supabase.rpc('move_list', {
        list_id: id,
        before_list_id: beforeId ?? undefined,
      })
      unsavedListMoves.current -= 1
      if (saved(error, 'move the list') && data) {
        savedListPositions.current = positionsOf(data)
        change((b) => ({ ...b, lists: data.reduce(mergeList, b.lists) }))
        return true
      }
      // With another move waiting, that one settles the order when it finishes.
      if (unsavedListMoves.current > 0) return false
      const positions = savedListPositions.current
      change((b) => ({
        ...b,
        lists: b.lists.map((list) => ({
          ...list,
          position: positions.get(list.id) ?? list.position,
        })),
      }))
      return false
    })
    moveQueue.current = save.then(
      () => undefined,
      () => undefined
    )
    return save
  }

  /** Deletes a list or card. Returns an id for restore(), or null if it failed. */
  async function deleteItem(type: 'list' | 'card', id: string): Promise<string | null> {
    const { data, error } = await supabase.rpc('delete_item', { item_type: type, item_id: id })
    if (!saved(error, `delete the ${type}`) || !data) return null
    change((b) => ({
      ...b,
      lists: b.lists.filter((list) => list.id !== id),
      cards: b.cards.filter((card) => card.id !== id),
    }))
    return data
  }

  /** Puts back what deleteItem() deleted. */
  async function restore(trashId: string) {
    const { error } = await supabase.rpc('restore_item', { trash_id: trashId })
    if (error) {
      console.error('Could not undo:', error)
      return false
    }
    await refresh()
    return true
  }

  /** Adds a card at the end of a list. Returns its id, or null if it failed. */
  async function addCard(listId: string, title: string): Promise<string | null> {
    const position = endPosition(board.cards.filter((card) => card.list_id === listId))
    const { data, error } = await supabase
      .from('cards')
      .insert({ list_id: listId, title, position })
      .select()
      .single()
    if (!saved(error, 'add the card') || !data) return null
    change((b) => ({ ...b, cards: mergeCard(b.cards, data) }))
    return data.id
  }

  /** Saves only the fields given, so that other people's edits to the rest survive. */
  async function saveCard(id: string, { list_id: listId, ...fields }: Partial<CardEdits>) {
    if (Object.keys(fields).length > 0) {
      const { data, error } = await supabase
        .from('cards')
        .update(fields)
        .eq('id', id)
        .select()
        .single()
      if (!saved(error, 'save the card') || !data) return false
      change((b) => ({ ...b, cards: mergeCard(b.cards, data) }))
    }
    return listId ? moveCard(id, listId, null) : true
  }

  /** Moves a card before another card, or to the end of the list. Shown at once, then saved. */
  async function moveCard(id: string, listId: string, beforeId: string | null) {
    const waiting = unsavedMoves.current
    waiting.set(id, (waiting.get(id) ?? 0) + 1)
    change((b) => {
      const others = b.cards.filter((card) => card.list_id === listId && card.id !== id)
      const position = positionBefore(others, beforeId)
      return {
        ...b,
        cards: b.cards.map((card) =>
          card.id === id ? { ...card, list_id: listId, position } : card
        ),
      }
    })

    // One at a time, so that quick successive moves are saved in the order they were made.
    const save = moveQueue.current.then(async () => {
      const { data, error } = await supabase.rpc('move_card', {
        card_id: id,
        to_list_id: listId,
        before_card_id: beforeId ?? undefined,
      })
      const left = (waiting.get(id) ?? 1) - 1
      if (left > 0) waiting.set(id, left)
      else waiting.delete(id)

      if (saved(error, 'move the card') && data) {
        change((b) => ({ ...b, cards: mergeCard(b.cards, data) }))
        return true
      }
      // Put the card back where the database says it is.
      const { data: actual } = await supabase.from('cards').select().eq('id', id).maybeSingle()
      change((b) => ({
        ...b,
        cards: actual ? upsert(b.cards, actual) : b.cards.filter((card) => card.id !== id),
      }))
      return false
    })
    moveQueue.current = save.then(
      () => undefined,
      () => undefined
    )
    return save
  }

  return {
    board,
    isGone,
    isConnected,
    error,
    dismissError: () => setError(null),
    renameBoard,
    addList,
    renameList,
    moveList,
    deleteItem,
    restore,
    addCard,
    saveCard,
    moveCard,
  }
}
