/** Ignores capitals and accents, so that "cafe" finds "Café". */
function simplify(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Whether every word of the search is somewhere in the card's title or description. */
export function matchesSearch(
  card: { title: string; description: string | null },
  search: string
): boolean {
  const text = simplify(`${card.title} ${card.description ?? ''}`)
  return simplify(search)
    .split(/\s+/)
    .every((word) => text.includes(word))
}
