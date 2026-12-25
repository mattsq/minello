import { redirect } from 'next/navigation'
import Header from '@/components/Header'
import { UndoProvider } from '@/components/Undo'
import { createClient } from '@/lib/supabase/server'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data) redirect('/login')

  return (
    <div className="app">
      <Header email={data.claims.email ?? ''} />
      <UndoProvider>
        <main>{children}</main>
      </UndoProvider>
    </div>
  )
}
