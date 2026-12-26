'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { fetchBoard } from '@/lib/db/queries'
import type { BoardData, Card, CardEdits, ChecklistItem, List } from '@/lib/db/types'
import { endPosition, positionBefore } from '@/lib/positions'
import { saveBoard } from '@/lib/savedBoards'
import { useOnline } from './useOnline'

const RETRY_MS = 10_000

type Change<Row extends { [key: string]: unknown }> = RealtimePostgresChangesPayload<Row>

/** Adds the item, or replaces the one with the same id. */
function upsert<T extends { id: string }>(items: T[], item: T): T[] {
  return items.some((existing) => existing.id === item.id)
    ? items.map((existing) => (existing.id === item.id ? item : existing))
    : [...items, item]
}

/** Whether a row is an earlier version. Live updates can arrive after the answer to a later change. */
function isOlder(row: { updated_at: string }, than: { updated_at: string }): boolean {
  return Date.parse(row.updated_at) < Date.parse(than.updated_at)
}

/**
 * Holds a board's state, keeps it in step with other people's changes, and saves ours.
 *
 * Our own changes also come back through Realtime. That is harmless, because applying
 * the same row twice changes nothing. Only events that are out of date are skipped.
 *
 * With `isSavedCopy`, it only holds the copy, and leaves the network alone.
 */
export function useBoard(initial: BoardData, isSavedCopy = false) {
  const [supabase] = useState(createClient)
  const [board, setBoard] = useState(initial)
  const [isGone, setIsGone] = useState(false)
  const [isConnected, setIsConnected] = useState(false)
  // Whether the last attempt to load the board got an answer.
  const [isReachable, setIsReachable] = useState(true)
  const isOnline = useOnline()
  const isOffline = isSavedCopy || !isOnline || !isReachable
  const [error, setError] = useState<string | null>(null)

  // Goes up with every change, so refresh() can tell that what it fetched is out of date.
  const changeCount = useRef(0)
  // Cards and checklist items that we have moved or ticked off on screen only: how many saves
  // are waiting, and the item as the database last had it, to go back to when they fail.
  const unsaved = useRef(new Map<string, { count: number; confirmed: Card | ChecklistItem }>())
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  // What we deleted, until its live update arrives. Late updates about earlier changes to it
  // must not bring it back meanwhile. Once restored, that live update must not remove it.
  const deletions = useRef(new Map<string, 'deleted' | 'restored'>())
  // What restore() brings back, by the id that deleteItem() returned.
  const trashed = useRef(new Map<string, string[]>())
  // The number of list moves that are on screen but not saved yet.
  const unsavedListMoves = useRef(0)
  // Where the database last said the lists are, to go back to when a list move fails.
  const savedListPositions = useRef(new Map<string, number>())

  const change = useCallback((update: (board: BoardData) => BoardData) => {
    changeCount.current += 1
    setBoard(update)
  }, [])

  /**
   * Saves one change at a time, in the order they were made. Otherwise a slow connection could
   * delete a card before it has moved it, or put a new card above one that was moved before.
   */
  function enqueue<Result>(save: () => Promise<Result>): Promise<Result> {
    const result = saveQueue.current.then(save)
    saveQueue.current = result.catch(() => undefined)
    return result
  }

  /** Takes a card row from the database, unless what is on screen is newer. */
  const mergeCard = useCallback((cards: Card[], incoming: Card): Card[] => {
    const current = cards.find((card) => card.id === incoming.id)
    if (current && isOlder(incoming, current)) return cards
    if (current && unsaved.current.has(incoming.id)) {
      const { list_id, position, is_done } = current
      return upsert(cards, { ...incoming, list_id, position, is_done })
    }
    return upsert(cards, incoming)
  }, [])

  /** The same for a list row, but keeps the order on screen while we are changing it. */
  const mergeList = useCallback((lists: List[], incoming: List): List[] => {
    const current = lists.find((list) => list.id === incoming.id)
    if (current && isOlder(incoming, current)) return lists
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
        setIsReachable(true)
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
      setIsReachable(false)
    }
  }, [supabase, boardId, mergeCard, mergeList])

  useEffect(() => {
    if (isReachable) return
    const timer = setInterval(refresh, RETRY_MS)
    return () => clearInterval(timer)
  }, [isReachable, refresh])

  // Keep a copy on this device, for when there is no connection. Wait for changes to
  // be saved first, because one that fails must not end up in the copy.
  useEffect(() => {
    const isWaiting = unsaved.current.size > 0 || unsavedListMoves.current > 0
    if (!isOffline && !isGone && !isWaiting) saveBoard(board)
  }, [board, isOffline, isGone])

  useEffect(() => {
    if (isSavedCopy) return
    const wasDeleted = (id: string) => deletions.current.get(id) === 'deleted'
    /** Whether a delete event is news. If we have restored the item since, it is not. */
    const isStillDeleted = (id: string | undefined) => {
      if (!id) return false
      const isRestored = deletions.current.get(id) === 'restored'
      deletions.current.delete(id)
      return !isRestored
    }
    const onList = ({ new: row }: Change<List>) => {
      if ('id' in row && !wasDeleted(row.id)) change((b) => ({ ...b, lists: mergeList(b.lists, row) }))
    }
    // Delete events carry only the id, so they cannot be filtered by board.
    const onListDelete = ({ old }: Change<List>) => {
      const id = old_id(old)
      if (!isStillDeleted(id)) return
      change((b) => ({ ...b, lists: b.lists.filter((list) => list.id !== id) }))
    }
    // Cards have no board id to filter by. Cards from other boards belong to no list
    // here, so they never appear on screen.
    const onCard = (event: Change<Card>) => {
      if (event.eventType === 'DELETE') {
        const id = old_id(event.old)
        if (!isStillDeleted(id)) return
        change((b) => ({ ...b, cards: b.cards.filter((card) => card.id !== id) }))
      } else if (!wasDeleted(event.new.id)) {
        const row = event.new
        change((b) => ({ ...b, cards: mergeCard(b.cards, row) }))
      }
    }
    // Like cards, checklist items have no board id to filter by.
    const onItem = (event: Change<ChecklistItem>) => {
      if (event.eventType === 'DELETE') {
        const id = old_id(event.old)
        if (!isStillDeleted(id)) return
        change((b) => ({
          ...b,
          checklistItems: b.checklistItems.filter((item) => item.id !== id),
        }))
      } else if (!wasDeleted(event.new.id)) {
        const row = event.new
        change((b) => ({ ...b, checklistItems: upsert(b.checklistItems, row) }))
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
      .on('postgres_changes', { event: '*', schema, table: 'checklist_items' }, onItem)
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
        // Live updates that we missed while disconnected never arrive.
        if (status === 'SUBSCRIBED') deletions.current.clear()
        // Catch up on anything that happened before we were listening.
        // After a failure, find out whether the server can be reached at all.
        if (status !== 'CLOSED') void refresh()
      })

    // Phones suspend the connection in the background without always reporting it.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', refresh)

    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', refresh)
      void supabase.removeChannel(channel)
    }
  }, [supabase, boardId, isSavedCopy, change, mergeCard, mergeList, refresh])

  /** Reports a failed save. Returns whether the save worked. */
  function saved(problem: { message: string } | null, action: string): boolean {
    if (!problem) {
      setError(null)
      return true
    }
    console.error(`Could not ${action}:`, problem)
    setError(`Could not ${action}. Please try again.`)
    void refresh() // Shows "Offline" if the connection is the reason.
    return false
  }

  async function renameBoard(name: string) {
    const { error } = await enqueue(async () =>
      supabase.from('boards').update({ name }).eq('id', boardId).select().single()
    )
    if (!saved(error, 'rename the board')) return false
    change((b) => ({ ...b, name }))
    return true
  }

  async function addList(name: string) {
    const position = endPosition(board.lists)
    const { data, error } = await enqueue(async () =>
      supabase.from('lists').insert({ board_id: boardId, name, position }).select().single()
    )
    if (!saved(error, 'add the list') || !data) return false
    change((b) => ({ ...b, lists: upsert(b.lists, data) }))
    return true
  }

  async function renameList(id: string, name: string) {
    const { data, error } = await enqueue(async () =>
      supabase.from('lists').update({ name }).eq('id', id).select().single()
    )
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

    return enqueue(async () => {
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
  }

  /** Runs a request that deletes these ids. Its live update may arrive before its answer. */
  async function expectDeletion<Result extends { error: unknown }>(
    ids: string[],
    request: () => Promise<Result>
  ): Promise<Result> {
    ids.forEach((id) => deletions.current.set(id, 'deleted'))
    const result = await request()
    if (result.error) ids.forEach((id) => deletions.current.delete(id))
    return result
  }

  /** Deletes a list or card. Returns an id for restore(), or null if it failed. */
  async function deleteItem(type: 'list' | 'card', id: string): Promise<string | null> {
    // The cards of a list are left out, because somebody may have moved them elsewhere just before.
    const items = board.checklistItems.filter((item) => item.card_id === id)
    const ids = [id, ...items.map((item) => item.id)]
    const { data, error } = await enqueue(() =>
      expectDeletion(ids, async () =>
        supabase.rpc('delete_item', { item_type: type, item_id: id })
      )
    )
    if (!saved(error, `delete the ${type}`) || !data) return null
    trashed.current.set(data, ids)
    change((b) => ({
      ...b,
      lists: b.lists.filter((list) => list.id !== id),
      cards: b.cards.filter((card) => card.id !== id),
    }))
    return data
  }

  /** Puts back what deleteItem() deleted. */
  async function restore(trashId: string) {
    const { error } = await enqueue(async () =>
      supabase.rpc('restore_item', { trash_id: trashId })
    )
    if (error) {
      console.error('Could not undo:', error)
      return false
    }
    for (const id of trashed.current.get(trashId) ?? []) {
      if (deletions.current.has(id)) deletions.current.set(id, 'restored')
    }
    await refresh()
    return true
  }

  /** Adds a card at the end of a list. Returns its id, or null if it failed. */
  async function addCard(listId: string, title: string): Promise<string | null> {
    const position = endPosition(board.cards.filter((card) => card.list_id === listId))
    const { data, error } = await enqueue(async () =>
      supabase.from('cards').insert({ list_id: listId, title, position }).select().single()
    )
    if (!saved(error, 'add the card') || !data) return null
    change((b) => ({ ...b, cards: mergeCard(b.cards, data) }))
    return data.id
  }

  /** Saves only the fields given, so that other people's edits to the rest survive. */
  async function saveCard(id: string, { list_id: listId, ...fields }: Partial<CardEdits>) {
    if (Object.keys(fields).length > 0) {
      const { data, error } = await enqueue(async () =>
        supabase.from('cards').update(fields).eq('id', id).select().single()
      )
      if (!saved(error, 'save the card') || !data) return false
      change((b) => ({ ...b, cards: mergeCard(b.cards, data) }))
    }
    return listId ? moveCard(id, listId, null) : true
  }

  function startSaving(item: Card | ChecklistItem) {
    const waiting = unsaved.current.get(item.id)
    unsaved.current.set(item.id, {
      count: (waiting?.count ?? 0) + 1,
      // While a save is waiting, what is on screen is not what the database has.
      confirmed: waiting?.confirmed ?? item,
    })
  }

  /** Takes the new row if the save worked. Returns whether other saves are still waiting. */
  function finishSaving(id: string, row: Card | ChecklistItem | null): boolean {
    const waiting = unsaved.current.get(id)
    if (!waiting || waiting.count === 1) {
      unsaved.current.delete(id)
      return false
    }
    const { count, confirmed } = waiting
    unsaved.current.set(id, { count: count - 1, confirmed: row ?? confirmed })
    return true
  }

  /** Shows a change to a card at once, then saves it. Puts the card back if that fails. */
  function changeCard(
    id: string,
    action: string,
    update: (card: Card, board: BoardData) => Card,
    request: () => PromiseLike<{ data: Card | null; error: { message: string } | null }>
  ): Promise<boolean> {
    const current = board.cards.find((card) => card.id === id)
    if (current) startSaving(current)
    change((b) => ({
      ...b,
      cards: b.cards.map((card) => (card.id === id ? update(card, b) : card)),
    }))

    return enqueue(async () => {
      const { data, error } = await request()
      if (saved(error, action) && data) {
        finishSaving(id, data)
        change((b) => ({ ...b, cards: mergeCard(b.cards, data) }))
        return true
      }
      // Put the card back the way the database has it.
      const lookup = await supabase.from('cards').select().eq('id', id).maybeSingle()
      // Without a connection we cannot ask, so go by what the database last told us.
      const actual = lookup.error
        ? (unsaved.current.get(id)?.confirmed as Card | undefined)
        : lookup.data
      // Not before the lookup, or the failed change could end up in the saved copy meanwhile.
      // With another save waiting, that one settles how the card looks when it finishes.
      if (finishSaving(id, actual ?? null)) return false
      change((b) => ({
        ...b,
        cards: actual ? upsert(b.cards, actual) : b.cards.filter((card) => card.id !== id),
      }))
      return false
    })
  }

  /** Moves a card before another card, or to the end of the list. */
  function moveCard(id: string, listId: string, beforeId: string | null) {
    return changeCard(
      id,
      'move the card',
      (card, b) => {
        const others = b.cards.filter((other) => other.list_id === listId && other.id !== id)
        return { ...card, list_id: listId, position: positionBefore(others, beforeId) }
      },
      () =>
        supabase.rpc('move_card', {
          card_id: id,
          to_list_id: listId,
          before_card_id: beforeId ?? undefined,
        })
    )
  }

  function setCardDone(id: string, isDone: boolean) {
    return changeCard(
      id,
      isDone ? 'finish the card' : 'reopen the card',
      (card) => ({ ...card, is_done: isDone }),
      () => supabase.from('cards').update({ is_done: isDone }).eq('id', id).select().single()
    )
  }

  async function addChecklistItem(cardId: string, text: string) {
    const { data, error } = await enqueue(async () =>
      supabase.from('checklist_items').insert({ card_id: cardId, text }).select().single()
    )
    if (!saved(error, 'add the item') || !data) return false
    change((b) => ({ ...b, checklistItems: upsert(b.checklistItems, data) }))
    return true
  }

  /** Shown at once, then saved. */
  function setChecklistItemDone(id: string, isDone: boolean) {
    const item = board.checklistItems.find((candidate) => candidate.id === id)
    if (!item) return
    const show = (shown: ChecklistItem) =>
      change((b) => ({
        ...b,
        checklistItems: b.checklistItems.map((other) => (other.id === id ? shown : other)),
      }))
    startSaving(item)
    show({ ...item, is_done: isDone })
    void enqueue(async () => {
      const { data, error } = await supabase
        .from('checklist_items')
        .update({ is_done: isDone })
        .eq('id', id)
        .select()
        .single()
      const isSaved = saved(error, 'save the item')
      const confirmed = unsaved.current.get(id)?.confirmed as ChecklistItem | undefined
      // With another save waiting, that one settles how the item looks when it finishes.
      if (finishSaving(id, isSaved ? data : null)) return
      const row = isSaved ? data : confirmed
      if (row) show(row)
    })
  }

  async function deleteChecklistItem(id: string) {
    const { error } = await enqueue(() =>
      expectDeletion([id], async () => supabase.from('checklist_items').delete().eq('id', id))
    )
    if (!saved(error, 'remove the item')) return
    change((b) => ({ ...b, checklistItems: b.checklistItems.filter((item) => item.id !== id) }))
  }

  return {
    board,
    isGone,
    status: isOffline ? 'Offline' : isConnected ? 'Live' : 'Connecting…',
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
    setCardDone,
    addChecklistItem,
    setChecklistItemDone,
    deleteChecklistItem,
  }
}
