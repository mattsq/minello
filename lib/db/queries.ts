import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { assignColors, displayName } from '@/lib/people'
import type { BoardData, Member, Task, WorkspaceData } from './types'

type Client = SupabaseClient<Database>

const MEMBERS = 'workspace_members(user_id, role, created_at, profiles(email, name))'

interface MemberRow {
  user_id: string
  role: string
  created_at: string
  profiles: { email: string; name: string | null }
}

function toMembers(rows: MemberRow[]): Member[] {
  const sorted = [...rows].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.user_id.localeCompare(b.user_id)
  )
  const colors = assignColors(sorted.map((row) => row.user_id))
  return sorted.map(({ user_id, role, profiles }, index) => ({
    id: user_id,
    role,
    email: profiles.email,
    name: displayName(profiles),
    color: colors[index],
  }))
}

/** Loads the caller's own profile. The name is null until they choose one. */
export async function fetchProfile(supabase: Client, userId: string) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, name')
    .eq('id', userId)
    .single()

  if (error) throw new Error(`Could not load your profile: ${error.message}`)
  return data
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

/** Loads the unfinished cards assigned to somebody on every board, soonest first and undated ones last. */
export async function fetchTasks(supabase: Client, userId: string): Promise<Task[]> {
  const { data, error } = await supabase
    .from('cards')
    .select('*, lists(name, boards(id, name))')
    .eq('assignee_id', userId)
    .eq('is_done', false)
    .order('due_on', { nullsFirst: false })
    .order('created_at')
    .order('id')

  if (error) throw new Error(`Could not load your tasks: ${error.message}`)

  return data.map(({ lists: list, ...card }) => ({
    ...card,
    listName: list.name,
    boardId: list.boards.id,
    boardName: list.boards.name,
  }))
}
