'use client'

import { useState } from 'react'
import Avatar from '@/components/Avatar'
import type { WorkspaceData } from '@/lib/db/types'
import { createClient } from '@/lib/supabase/client'

interface MembersProps {
  workspace: WorkspaceData
  userId: string
  isOwner: boolean
  run: (
    action: string,
    request: PromiseLike<{ error: { message: string } | null }>
  ) => Promise<boolean>
}

export default function Members({ workspace, userId, isOwner, run }: MembersProps) {
  const supabase = createClient()
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  async function invite(event: React.FormEvent) {
    event.preventDefault()
    const address = email.trim().toLowerCase()
    if (workspace.members.some((member) => member.email.toLowerCase() === address)) {
      return setMessage(`${address} is already a member.`)
    }
    if (workspace.invites.some((pending) => pending.email === address)) {
      return setMessage(`${address} is already invited.`)
    }
    setMessage(null)
    const isInvited = await run(
      'create the invite',
      supabase.from('workspace_invites').insert({ workspace_id: workspace.id, email: address })
    )
    if (!isInvited) return
    setEmail('')
    // The app sends no invite email, so say what to do next.
    setMessage(
      `${address} is invited. Ask them to log in at ${window.location.origin} with that address.`
    )
  }

  function removeMember(memberId: string, question: string) {
    if (!window.confirm(question)) return
    void run(
      'remove the member',
      supabase
        .from('workspace_members')
        .delete()
        .eq('workspace_id', workspace.id)
        .eq('user_id', memberId)
    )
  }

  return (
    <details className="members">
      <summary>Members ({workspace.members.length})</summary>
      <ul>
        {workspace.members.map((member) => (
          <li key={member.id} data-testid="member">
            <Avatar member={member} />
            <span className="member-name">
              {member.name}
              {member.id === userId && ' (you)'}
              <span className="member-email">{member.email}</span>
            </span>
            {member.role === 'owner' && <span className="badge">Owner</span>}
            {isOwner && member.id !== userId && (
              <button
                type="button"
                onClick={() =>
                  removeMember(member.id, `Remove ${member.name} from "${workspace.name}"?`)
                }
              >
                Remove
              </button>
            )}
            {!isOwner && member.id === userId && (
              <button
                type="button"
                onClick={() =>
                  removeMember(member.id, `Leave "${workspace.name}"? You will lose access to it.`)
                }
              >
                Leave
              </button>
            )}
          </li>
        ))}
        {workspace.invites.map((pending) => (
          <li key={pending.id} data-testid="invite">
            <span className="member-name">{pending.email}</span>
            <span className="badge">Invited</span>
            <button
              type="button"
              onClick={() =>
                run(
                  'revoke the invite',
                  supabase.from('workspace_invites').delete().eq('id', pending.id)
                )
              }
            >
              Revoke
            </button>
          </li>
        ))}
      </ul>
      <form className="invite-form" onSubmit={invite}>
        <input
          type="email"
          required
          aria-label="Email to invite"
          placeholder="Email to invite"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <button type="submit" className="primary">
          Invite
        </button>
      </form>
      {message && <p role="status">{message}</p>}
    </details>
  )
}
