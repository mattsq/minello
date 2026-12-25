export interface TextPart {
  text: string
  /** Set when this part is a web address. */
  href?: string
}

/** Splits text into plain parts and web addresses. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = []
  let end = 0
  for (const match of text.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"]+/gi)) {
    let address = match[0].replace(/[.,;:!?'*]+$/, '')
    // A closing bracket belongs to the sentence, unless the address opened one.
    if (address.endsWith(')') && !address.includes('(')) {
      address = address.slice(0, -1).replace(/[.,;:!?'*]+$/, '')
    }
    const href = /^www\./i.test(address) ? `https://${address}` : address
    if (!URL.canParse(href)) continue
    if (match.index > end) parts.push({ text: text.slice(end, match.index) })
    parts.push({ text: address, href })
    end = match.index + address.length
  }
  if (end < text.length) parts.push({ text: text.slice(end) })
  return parts
}
