'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import AddForm from '@/components/AddForm'
import EditableTitle from '@/components/EditableTitle'
import Menu from '@/components/Menu'
import { useOfferUndo } from '@/components/Undo'
import type { WorkspaceData } from '@/lib/db/types'
import { createClient } from '@/lib/supabase/client'
import Members from './Members'

interface WorkspaceProps {
  workspace: WorkspaceData
  userId: string
}

/** One workspace on the boards page: its boards, and who can see them. */
export default function Workspace({ workspace, userId }: WorkspaceProps) {
  const router = useRouter()
  const offerUndo = useOfferUndo()
  const [error, setError] = useState<string | null>(null)
  const isOwner = workspace.members.some(({ id, role }) => id === userId && role === 'owner')

  /** Runs a change, then reloads the page's data or says what went wrong. */
  async function run(
    action: string,
    request: PromiseLike<{ error: { message: string; code?: string } | null }>
  ): Promise<boolean> {
    const { error: problem } = await request
    if (problem) {
      console.error(`Could not ${action}:`, problem)
      setError(`Could not ${action}. Please try again.`)
      return false
    }
    setError(null)
    router.refresh()
    return true
  }

  const supabase = createClient()

  async function deleteBoard(id: string, name: string) {
    const deletion = await supabase.rpc('delete_item', { item_type: 'board', item_id: id })
    if (!(await run('delete the board', Promise.resolve(deletion))) || !deletion.data) return
    const trashId = deletion.data
    offerUndo(`Deleted the board "${name}".`, async () => {
      const { error } = await supabase.rpc('restore_item', { trash_id: trashId })
      if (error) console.error('Could not undo:', error)
      else router.refresh()
      return !error
    })
  }

  return (
    <section className="workspace" aria-label={workspace.name}>
      {isOwner ? (
        <EditableTitle
          as="h2"
          label="Workspace"
          value={workspace.name}
          onSave={(name) =>
            run(
              'rename the workspace',
              supabase.from('workspaces').update({ name }).eq('id', workspace.id)
            )
          }
        />
      ) : (
        <h2 className="title">{workspace.name}</h2>
      )}

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}

      <ul className="boards">
        {workspace.boards.map((board) => (
          <li key={board.id}>
            <Link href={`/app/board/${board.id}`}>{board.name}</Link>
            <Menu label={`Options for board ${board.name}`}>
              <button
                type="button"
                className="danger"
                onClick={() => deleteBoard(board.id, board.name)}
              >
                Delete board
              </button>
            </Menu>
          </li>
        ))}
        <li>
          <AddForm
            prompt="Create a board"
            label="Board name"
            onAdd={(name) =>
              run(
                'create the board',
                supabase.from('boards').insert({ name, workspace_id: workspace.id })
              )
            }
          />
        </li>
      </ul>

      <Members workspace={workspace} userId={userId} isOwner={isOwner} run={run} />
    </section>
  )
}
