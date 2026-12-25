'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'

/** Lets people choose the name that others in their workspaces see. */
export default function NameForm({ userId, name }: { userId: string; name: string | null }) {
  const router = useRouter()
  const [value, setValue] = useState(name ?? '')
  const [isSaving, setIsSaving] = useState(false)
  const [result, setResult] = useState<'saved' | 'failed' | null>(null)

  async function save(event: React.FormEvent) {
    event.preventDefault()
    setIsSaving(true)
    const { error } = await createClient()
      .from('profiles')
      .update({ name: value.trim() })
      .eq('id', userId)
      .select()
      .single()
    setIsSaving(false)
    if (error) {
      console.error('Could not save the name:', error)
      return setResult('failed')
    }
    setValue(value.trim())
    setResult('saved')
    // The header shows the name too.
    router.refresh()
  }

  return (
    <form className="name-form" onSubmit={save}>
      <label>
        Your name
        <input
          required
          maxLength={50}
          autoComplete="given-name"
          placeholder="For example, Sam or Grandma"
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setResult(null)
          }}
        />
      </label>
      <div className="actions">
        <button type="submit" className="primary" disabled={isSaving || !value.trim()}>
          Save
        </button>
      </div>
      {result === 'saved' && (
        <p role="status">Saved. Everyone in your workspaces sees this name.</p>
      )}
      {result === 'failed' && (
        <p className="notice error" role="alert">
          Could not save your name. Please try again.
        </p>
      )}
    </form>
  )
}
