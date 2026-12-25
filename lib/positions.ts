interface Positioned {
  id: string
  position: number
}

/** Sort order for lists and cards. The id settles ties, as move_card() does in the database. */
export function byPosition(a: Positioned, b: Positioned): number {
  return a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

/** Position for a new item at the end. */
export function endPosition(items: Positioned[]): number {
  return Math.max(0, ...items.map((item) => item.position)) + 1
}

/**
 * Position directly before another item, or at the end when `beforeId` is null.
 * Used to show a move at once; move_card() in the database decides the real value
 * and makes room when neighbours are too close together.
 */
export function positionBefore(items: Positioned[], beforeId: string | null): number {
  const sorted = [...items].sort(byPosition)
  const index = sorted.findIndex((item) => item.id === beforeId)
  if (index === -1) return endPosition(sorted)
  if (index === 0) return sorted[0].position - 1
  return (sorted[index - 1].position + sorted[index].position) / 2
}
