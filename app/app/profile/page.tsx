import { redirect } from 'next/navigation'
import NameForm from '@/components/NameForm'
import { fetchProfile } from '@/lib/db/queries'
import { createClient } from '@/lib/supabase/server'

export default async function ProfilePage() {
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  if (!data) redirect('/login')
  const profile = await fetchProfile(supabase, data.claims.sub)

  return (
    <div className="page">
      <h1>Your profile</h1>
      <p>You are logged in as {profile.email}.</p>
      <NameForm userId={profile.id} name={profile.name} />
    </div>
  )
}
