'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { keepSavedBoards } from '@/lib/savedBoards'
import { createClient } from '@/lib/supabase/client'

export default function Header({ name }: { name: string }) {
  const router = useRouter()

  // Also covers signing out in another tab, and a session that can no longer be renewed.
  useEffect(() => {
    const { data } = createClient().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        keepSavedBoards([])
        router.replace('/login')
        router.refresh()
      }
    })
    return () => data.subscription.unsubscribe()
  }, [router])

  return (
    <header className="header">
      <Link href="/app/boards">FamilyBoard</Link>
      <Link href="/app/tasks" className="header-link">
        My tasks
      </Link>
      <Link href="/app/profile" className="header-name" title="Your profile" data-testid="user-name">
        {name}
      </Link>
      {/* "local" signs out this device only */}
      <button type="button" onClick={() => createClient().auth.signOut({ scope: 'local' })}>
        Log out
      </button>
    </header>
  )
}
