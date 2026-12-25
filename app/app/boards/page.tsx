import Link from 'next/link'
import { redirect } from 'next/navigation'
import Workspace from '@/components/Boards/Workspace'
import KeepSavedBoards from '@/components/Offline/KeepSavedBoards'
import { fetchProfile, fetchWorkspaces } from '@/lib/db/queries'
import { displayName } from '@/lib/people'
import { createClient } from '@/lib/supabase/server'

export default async function BoardsPage() {
  const supabase = await createClient()

  // Joins any workspace we were invited to, and makes sure that we have at least one.
  const { error } = await supabase.rpc('ensure_workspace')
  if (error) throw new Error(`Could not prepare your workspace: ${error.message}`)

  const { data } = await supabase.auth.getClaims()
  if (!data) redirect('/login')
  const userId = data.claims.sub
  const [workspaces, profile] = await Promise.all([
    fetchWorkspaces(supabase),
    fetchProfile(supabase, userId),
  ])

  return (
    <div className="page">
      <h1>My boards</h1>
      {!profile.name && (
        <p className="notice">
          Your family sees you as “{displayName(profile)}”.{' '}
          <Link href="/app/profile">Choose your name</Link>
        </p>
      )}
      <KeepSavedBoards ids={workspaces.flatMap(({ boards }) => boards.map(({ id }) => id))} />
      {workspaces.map((workspace) => (
        <Workspace key={workspace.id} workspace={workspace} userId={userId} />
      ))}
    </div>
  )
}
