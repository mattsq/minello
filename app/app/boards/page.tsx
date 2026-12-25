import Workspace from '@/components/Boards/Workspace'
import KeepSavedBoards from '@/components/Offline/KeepSavedBoards'
import { fetchWorkspaces } from '@/lib/db/queries'
import { createClient } from '@/lib/supabase/server'

export default async function BoardsPage() {
  const supabase = await createClient()

  // Joins any workspace we were invited to, and makes sure that we have at least one.
  const { error } = await supabase.rpc('ensure_workspace')
  if (error) throw new Error(`Could not prepare your workspace: ${error.message}`)

  const [workspaces, { data }] = await Promise.all([
    fetchWorkspaces(supabase),
    supabase.auth.getClaims(),
  ])

  return (
    <div className="page">
      <h1>My boards</h1>
      <KeepSavedBoards ids={workspaces.flatMap(({ boards }) => boards.map(({ id }) => id))} />
      {workspaces.map((workspace) => (
        <Workspace key={workspace.id} workspace={workspace} userId={data?.claims.sub ?? ''} />
      ))}
    </div>
  )
}
