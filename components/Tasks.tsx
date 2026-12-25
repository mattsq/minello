'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import DueDate from '@/components/Cards/DueDate'
import type { Task } from '@/lib/db/types'
import { createClient } from '@/lib/supabase/client'

/**
 * The unfinished cards assigned to one person, across all their boards. A card that is ticked
 * off stays, crossed out, until the next refresh, so that a slip of the finger can be undone.
 */
export default function Tasks({ tasks }: { tasks: Task[] }) {
  const router = useRouter()
  const [doneIds, setDoneIds] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  // Freshly loaded tasks already include what we ticked off.
  const [lastTasks, setLastTasks] = useState(tasks)
  if (tasks !== lastTasks) {
    setLastTasks(tasks)
    setDoneIds([])
  }

  // The installed app can stay open for days, so catch up whenever it is looked at again.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') router.refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [router])

  async function setDone(id: string, isDone: boolean) {
    const show = (value: boolean) =>
      setDoneIds((ids) => [...ids.filter((other) => other !== id), ...(value ? [id] : [])])
    show(isDone)
    const { error: problem } = await createClient()
      .from('cards')
      .update({ is_done: isDone })
      .eq('id', id)
      .select('id')
      .single()
    // Shown again, in case a refresh that began before the save has just finished.
    show(problem ? !isDone : isDone)
    if (problem) console.error('Could not save the task:', problem)
    setError(problem ? 'Could not save the change. Please try again.' : null)
  }

  if (tasks.length === 0) {
    return <p>Nothing to do. Cards that are assigned to you on any board appear here.</p>
  }

  return (
    <>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      <ul className="tasks">
        {tasks.map((task) => {
          const isDone = doneIds.includes(task.id)
          return (
            <li key={task.id} className="card" data-done={isDone || undefined} data-testid="task">
              <label className="card-check">
                <input
                  type="checkbox"
                  aria-label={`Finished: ${task.title}`}
                  checked={isDone}
                  onChange={(event) => void setDone(task.id, event.target.checked)}
                />
              </label>
              <Link href={`/app/board/${task.boardId}?card=${task.id}`} className="card-body">
                <span className="card-title">{task.title}</span>
                <span className="card-meta">
                  <span>
                    {task.boardName} · {task.listName}
                  </span>
                  {task.due_on && <DueDate day={task.due_on} isDone={isDone} />}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </>
  )
}
