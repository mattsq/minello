'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { formatDay } from '@/components/Cards/CardFace'
import type { Task } from '@/lib/db/types'

/** The cards assigned to one person, across all their boards. */
export default function Tasks({ tasks }: { tasks: Task[] }) {
  const router = useRouter()

  // The installed app can stay open for days, so catch up whenever it is looked at again.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') router.refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [router])

  if (tasks.length === 0) {
    return <p>Nothing to do. Cards that are assigned to you on any board appear here.</p>
  }

  return (
    <ul className="tasks">
      {tasks.map((task) => (
        <li key={task.id} data-testid="task">
          <Link href={`/app/board/${task.boardId}?card=${task.id}`}>
            <span className="card-title">{task.title}</span>
            <span className="card-meta">
              <span>
                {task.boardName} · {task.listName}
              </span>
              {task.due_on && <span>Due {formatDay(task.due_on)}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
