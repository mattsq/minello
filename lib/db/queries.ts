import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import type { BoardData, Member, WorkspaceData } from './types'

type Client = SupabaseClient<Database>

const MEMBERS = 'workspace_members(user_id, role, created_at, profiles(email))'

function toMembers(
  rows: { user_id: string; role: string; created_at: string; profiles: { email: string } }[]
): Member[] {
  return [...rows]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((row) => ({ id: row.user_id, role: row.role, email: row.profiles.email }))
}

/**
 * Loads a board with everything on it. Returns null when it does not exist or the
 * caller may not see it: RLS makes the two cases look the same on purpose.
 */
export async function fetchBoard(supabase: Client, boardId: string): Promise<BoardData | null> {
  const { data, error } = await supabase
    .from('boards')
    .select(`id, name, workspaces(name, ${MEMBERS}), lists(*, cards(*, checklist_items(*)))`)
    .eq('id', boardId)
    .maybeSingle()

  if (error) {
    // "invalid input syntax for type uuid": a mistyped address, so not found
    if (error.code === '22P02') return null
    throw new Error(`Could not load the board: ${error.message}`)
  }
  if (!data) return null

  const cards = data.lists.flatMap((list) => list.cards)
  return {
    id: data.id,
    name: data.name,
    workspaceName: data.workspaces.name,
    members: toMembers(data.workspaces.workspace_members),
    lists: data.lists,
    cards,
    checklistItems: cards.flatMap((card) => card.checklist_items),
  }
}

/** Loads every workspace that the caller belongs to, oldest first. */
export async function fetchWorkspaces(supabase: Client): Promise<WorkspaceData[]> {
  const { data, error } = await supabase
    .from('workspaces')
    .select(`id, name, ${MEMBERS}, workspace_invites(id, email), boards(id, name)`)
    .order('created_at')
    .order('created_at', { referencedTable: 'boards', ascending: false })
    .order('created_at', { referencedTable: 'workspace_invites', ascending: false })

  if (error) throw new Error(`Could not load your boards: ${error.message}`)

  return data.map((workspace) => ({
    id: workspace.id,
    name: workspace.name,
    members: toMembers(workspace.workspace_members),
    invites: workspace.workspace_invites,
    boards: workspace.boards,
  }))
}
