import { redirect } from 'next/navigation'
import Tasks from '@/components/Tasks'
import { fetchTasks } from '@/lib/db/queries'
import { createClient } from '@/lib/supabase/server'

export default async function TasksPage() {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data) redirect('/login')

  return (
    <div className="page">
      <h1>My tasks</h1>
      <Tasks tasks={await fetchTasks(supabase, data.claims.sub)} />
    </div>
  )
}
