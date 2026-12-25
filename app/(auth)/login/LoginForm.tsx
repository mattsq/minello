'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { keepSavedBoards } from '@/lib/savedBoards'
import { createClient } from '@/lib/supabase/client'

/**
 * Emails a login link and a code. The code matters on phones: a link opens in the
 * browser, which does not share its session with the app on the home screen.
 */
export default function LoginForm({ linkFailed }: { linkFailed: boolean }) {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [isSent, setIsSent] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [error, setError] = useState<string | null>(
    linkFailed ? 'That login link did not work. Request a new one, or use the code instead.' : null
  )

  // Nobody is logged in here, so leave nothing for the next person to read.
  useEffect(() => keepSavedBoards([]), [])

  async function attempt(request: () => Promise<{ error: { message: string } | null }>) {
    setIsBusy(true)
    setError(null)
    const { error: problem } = await request()
    setIsBusy(false)
    if (problem) setError(problem.message)
    return !problem
  }

  async function sendEmail(event: React.FormEvent) {
    event.preventDefault()
    const sent = await attempt(() =>
      createClient().auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      })
    )
    if (sent) setIsSent(true)
  }

  async function verifyCode(event: React.FormEvent) {
    event.preventDefault()
    const verified = await attempt(() =>
      createClient().auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' })
    )
    if (verified) {
      router.replace('/app/boards')
      router.refresh()
    }
  }

  return (
    <>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {isSent ? (
        <form onSubmit={verifyCode}>
          <p role="status">
            Check your email. Open the link that we sent to <strong>{email.trim()}</strong>, or type
            the code from it here.
          </p>
          <label>
            Code
            <input
              autoFocus
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\s*[0-9]{6,10}\s*"
              title="The digits from the email"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <button type="submit" className="primary" disabled={isBusy}>
            {isBusy ? 'Checking…' : 'Log in'}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsSent(false)
              setCode('')
              setError(null)
            }}
          >
            Use another email
          </button>
        </form>
      ) : (
        <form onSubmit={sendEmail}>
          <p>Enter your email and we will send you a link and a code to log in.</p>
          <label>
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <button type="submit" className="primary" disabled={isBusy}>
            {isBusy ? 'Sending…' : 'Send login email'}
          </button>
        </form>
      )}
    </>
  )
}
