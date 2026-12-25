/** The name somebody chose, or the start of their email address until they choose one. */
export function displayName({ name, email }: { name: string | null; email: string }): string {
  return name ?? email.split('@')[0]
}

// Dark enough for white text on top (a contrast of at least 4.5 to 1).
const COLORS = [
  '#1d4ed8',
  '#b91c1c',
  '#047857',
  '#7e22ce',
  '#b45309',
  '#be185d',
  '#0e7490',
  '#4d7c0f',
  '#4338ca',
  '#57534e',
]

/**
 * Picks a colour for each person. Somebody usually has the same colour everywhere, because
 * it depends on their id, but two people get the same one only when the colours run out.
 */
export function assignColors(ids: string[]): string[] {
  const taken = new Set<string>()
  return ids.map((id) => {
    const start = [...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9973, 0)
    const inOrder = COLORS.map((_, index) => COLORS[(start + index) % COLORS.length])
    const color = inOrder.find((candidate) => !taken.has(candidate)) ?? inOrder[0]
    taken.add(color)
    return color
  })
}
