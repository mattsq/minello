'use client'

import Link from 'next/link'
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import Board from '@/components/Board'
import { savedBoards } from '@/lib/savedBoards'

const RETRY_MS = 10_000

/** Opens the real page as soon as the server answers again. */
function useReturnWhenOnline() {
  useEffect(() => {
    async function tryAgain() {
      if (!navigator.onLine || document.visibilityState === 'hidden') return
      try {
        await fetch('/robots.txt', { method: 'HEAD', cache: 'no-store' })
      } catch {
        return
      }
      if (window.location.pathname === '/offline') window.location.replace('/app/boards')
      else window.location.reload()
    }
    const timer = setInterval(tryAgain, RETRY_MS)
    window.addEventListener('online', tryAgain)
    document.addEventListener('visibilitychange', tryAgain)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', tryAgain)
      document.removeEventListener('visibilitychange', tryAgain)
    }
  }, [])
}

/** Shows the saved copy of the board in the address, or a list of the boards saved here. */
export default function OfflinePage() {
  useReturnWhenOnline()

  // Not known while the page is being built, because it stands in for every address.
  const path = useSyncExternalStore(
    () => () => {},
    () => window.location.pathname,
    () => null
  )
  const boards = useMemo(() => (path === null ? [] : savedBoards()), [path])
  const open = boards.find(({ board }) => path === `/app/board/${board.id}`)

  return (
    <div className="app">
      <header className="header">
        <Link href="/app/boards" prefetch={false}>
          FamilyBoard
        </Link>
      </header>
      <main>
        {open ? (
          <Board initialBoard={open.board} savedAt={open.savedAt} />
        ) : (
          path !== null && (
            <div className="page">
              <h1>You are offline</h1>
              {boards.length > 0 ? (
                <>
                  <p>You can look at the boards that were opened on this device.</p>
                  <ul className="boards">
                    {boards.map(({ board }) => (
                      <li key={board.id}>
                        <Link href={`/app/board/${board.id}`} prefetch={false}>
                          {board.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p>Boards that you open on this device will be here the next time you are offline.</p>
              )}
            </div>
          )
        )}
      </main>
    </div>
  )
}
