import type { Member } from '@/lib/db/types'

/** A coloured circle with somebody's initial. Decorative: show their name beside it. */
export default function Avatar({ member }: { member: Member }) {
  return (
    <span className="avatar" style={{ background: member.color }} aria-hidden="true">
      {/* Spreading keeps an emoji in one piece */}
      {[...member.name][0]?.toUpperCase()}
    </span>
  )
}
