'use client'

import Link from 'next/link'
import { useEffect } from 'react'
import { removeSavedBoard } from '@/lib/savedBoards'

export default function NoAccess({ boardId }: { boardId: string }) {
  useEffect(() => removeSavedBoard(boardId), [boardId])

  return (
    <div className="message-page">
      <h1>You don&apos;t have access</h1>
      <p>
        This board does not exist, or it belongs to a workspace that you are not in. Ask a member of
        that workspace to invite you.
      </p>
      <Link className="button primary" href="/app/boards">
        Go to boards
      </Link>
    </div>
  )
}
