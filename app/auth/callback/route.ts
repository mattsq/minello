import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'

/** Where the link in a login email arrives. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl
  const code = searchParams.get('code')

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) return NextResponse.redirect(`${origin}/app/boards`)
    console.error('Login link failed:', error.message)
  }
  // The link has expired, was already used, or was opened in a different browser.
  return NextResponse.redirect(`${origin}/login?error=link`)
}
