'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import AddForm from '@/components/AddForm'
import EditableTitle from '@/components/EditableTitle'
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
            <button
              type="button"
              className="quiet"
              aria-label={`Delete board ${board.name}`}
              onClick={() => {
                if (window.confirm(`Delete the board "${board.name}" and everything on it?`)) {
                  void run(
                    'delete the board',
                    supabase.from('boards').delete().eq('id', board.id)
                  )
                }
              }}
            >
              ×
            </button>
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
