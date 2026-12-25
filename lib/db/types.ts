import type { Database } from './database.types'

type Tables = Database['public']['Tables']

export type List = Tables['lists']['Row']
export type Card = Tables['cards']['Row']
export type ChecklistItem = Tables['checklist_items']['Row']
export type CardEdits = Pick<Card, 'title' | 'description' | 'due_on' | 'assignee_id' | 'list_id'>

export interface Member {
  id: string
  /** The name they chose, or the start of their email address until they choose one. */
  name: string
  email: string
  /** Background colour of their initial, different for each member of a workspace. */
  color: string
  role: string
}

export interface BoardData {
  id: string
  name: string
  workspaceName: string
  members: Member[]
  lists: List[]
  cards: Card[]
  checklistItems: ChecklistItem[]
}

/** A card assigned to the caller, with where it is. */
export type Task = Card & { listName: string; boardId: string; boardName: string }

export interface WorkspaceData {
  id: string
  name: string
  members: Member[]
  invites: { id: string; email: string }[]
  boards: { id: string; name: string }[]
}
