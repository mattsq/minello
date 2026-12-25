import { redirect } from 'next/navigation'
import Header from '@/components/Header'
import { UndoProvider } from '@/components/Undo'
import { fetchProfile } from '@/lib/db/queries'
import { displayName } from '@/lib/people'
import { createClient } from '@/lib/supabase/server'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data) redirect('/login')

  const profile = await fetchProfile(supabase, data.claims.sub)

  return (
    <div className="app">
      <Header name={displayName(profile)} />
      <UndoProvider>
        <main>{children}</main>
      </UndoProvider>
    </div>
  )
}
