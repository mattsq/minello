'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { fetchBoard } from '@/lib/db/queries'
import type { BoardData, Card, CardEdits, List } from '@/lib/db/types'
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

/**
 * Holds a board's state, keeps it in step with other people's changes, and saves ours.
 *
 * Our own changes also come back through Realtime. That is harmless, because applying
 * the same row twice changes nothing, so events are never skipped.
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
  // Cards that we have moved on screen but not saved yet, with the number of moves waiting.
  const unsavedMoves = useRef(new Map<string, number>())
  const moveQueue = useRef<Promise<void>>(Promise.resolve())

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
        setBoard((previous) => ({
          ...fresh,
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
  }, [supabase, boardId, mergeCard])

  useEffect(() => {
    if (isReachable) return
    const timer = setInterval(refresh, RETRY_MS)
    return () => clearInterval(timer)
  }, [isReachable, refresh])

  // Keep a copy on this device, for when there is no connection. Wait for moves to be
  // saved first, because one that fails must not end up in the copy.
  useEffect(() => {
    if (!isOffline && !isGone && unsavedMoves.current.size === 0) saveBoard(board)
  }, [board, isOffline, isGone])

  useEffect(() => {
    if (isSavedCopy) return
    const onList = ({ new: row }: Change<List>) => {
      if ('id' in row) change((b) => ({ ...b, lists: upsert(b.lists, row) }))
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
      .on('postgres_changes', { event: 'DELETE', schema, table: 'boards' }, ({ old }) => {
        if (old.id === boardId) setIsGone(true)
      })
      .subscribe((status) => {
        setIsConnected(status === 'SUBSCRIBED')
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
  }, [supabase, boardId, isSavedCopy, change, mergeCard, refresh])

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
    change((b) => ({ ...b, lists: upsert(b.lists, data) }))
    return true
  }

  async function deleteList(id: string) {
    const { error } = await supabase.from('lists').delete().eq('id', id)
    if (!saved(error, 'delete the list')) return false
    change((b) => ({ ...b, lists: b.lists.filter((list) => list.id !== id) }))
    return true
  }

  async function addCard(listId: string, title: string) {
    const position = endPosition(board.cards.filter((card) => card.list_id === listId))
    const { data, error } = await supabase
      .from('cards')
      .insert({ list_id: listId, title, position })
      .select()
      .single()
    if (!saved(error, 'add the card') || !data) return false
    change((b) => ({ ...b, cards: mergeCard(b.cards, data) }))
    return true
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

  async function deleteCard(id: string) {
    const { error } = await supabase.from('cards').delete().eq('id', id)
    if (!saved(error, 'delete the card')) return false
    change((b) => ({ ...b, cards: b.cards.filter((card) => card.id !== id) }))
    return true
  }

  /** Moves a card before another card, or to the end of the list. Shown at once, then saved. */
  async function moveCard(id: string, listId: string, beforeId: string | null) {
    const waiting = unsavedMoves.current
    const original = board.cards.find((card) => card.id === id)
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
      const lookup = await supabase.from('cards').select().eq('id', id).maybeSingle()
      // Without a connection we cannot ask, so put it back where it was on screen.
      const actual = lookup.error ? original : lookup.data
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
    status: isOffline ? 'Offline' : isConnected ? 'Live' : 'Connecting…',
    error,
    dismissError: () => setError(null),
    renameBoard,
    addList,
    renameList,
    deleteList,
    addCard,
    saveCard,
    deleteCard,
    moveCard,
  }
}
