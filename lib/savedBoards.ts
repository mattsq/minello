import type { BoardData } from './db/types'

/**
 * Copies of the boards opened on this device, to show without a connection.
 * They are removed on logging out, and when we lose access to a board.
 */
export interface SavedBoard {
  board: BoardData
  savedAt: number
}

// Raise the number when BoardData changes in a way that older copies would break.
const PREFIX = 'saved-board-1:'
const MOST = 20

// Every function copes with storage that is full, blocked or damaged: the app works without it.

function savedKeys(): string[] {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith('saved-board-'))
  } catch {
    return []
  }
}

function read(key: string): SavedBoard | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

/** Every saved board, the most recent first. */
export function savedBoards(): SavedBoard[] {
  return savedKeys()
    .filter((key) => key.startsWith(PREFIX))
    .map(read)
    .filter((saved) => saved !== null)
    .sort((a, b) => b.savedAt - a.savedAt)
}

export function saveBoard(board: BoardData) {
  // Live updates also bring in cards and checklists from other boards. Those must not stay behind here
  // when we lose access to their own board.
  const lists = new Set(board.lists.map((list) => list.id))
  const cards = board.cards.filter((card) => lists.has(card.list_id))
  const cardIds = new Set(cards.map((card) => card.id))
  const checklistItems = board.checklistItems.filter((item) => cardIds.has(item.card_id))
  try {
    const saved: SavedBoard = {
      board: { ...board, cards, checklistItems },
      savedAt: Date.now(),
    }
    localStorage.setItem(PREFIX + board.id, JSON.stringify(saved))
  } catch (cause) {
    console.warn('Could not save the board for offline use:', cause)
  }
  if (savedKeys().length > MOST) {
    keepSavedBoards(
      savedBoards()
        .slice(0, MOST)
        .map((saved) => saved.board.id)
    )
  }
}

/** Removes every saved board except these. */
export function keepSavedBoards(ids: string[]) {
  const keep = new Set(ids.map((id) => PREFIX + id))
  for (const key of savedKeys()) if (!keep.has(key)) localStorage.removeItem(key)
}

export function removeSavedBoard(id: string) {
  if (savedKeys().includes(PREFIX + id)) localStorage.removeItem(PREFIX + id)
}
