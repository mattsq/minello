import Board from '@/components/Board'
import NoAccess from '@/components/NoAccess'
import { fetchBoard } from '@/lib/db/queries'
import { createClient } from '@/lib/supabase/server'

export default async function BoardPage({ params }: PageProps<'/app/board/[boardId]'>) {
  const { boardId } = await params
  const board = await fetchBoard(await createClient(), boardId)
  return board ? <Board initialBoard={board} /> : <NoAccess boardId={boardId} />
}
