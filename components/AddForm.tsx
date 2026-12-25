'use client'

import { useState } from 'react'
import { useReadOnly } from '@/lib/hooks/useReadOnly'

interface AddFormProps {
  /** Text of the button that opens the form, such as "Add a card". */
  prompt: string
  /** Name of the text field, such as "Card title". */
  label: string
  maxLength?: number
  className?: string
  /** Keep the form open after adding, to add several in a row. */
  keepOpen?: boolean
  onAdd: (value: string) => Promise<boolean>
}

/** A button that opens a one-field form. */
export default function AddForm({
  prompt,
  label,
  maxLength = 200,
  className = '',
  keepOpen = false,
  onAdd,
}: AddFormProps) {
  const isReadOnly = useReadOnly()
  const [isOpen, setIsOpen] = useState(false)
  const [value, setValue] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  if (!isOpen) {
    if (isReadOnly) return null
    return (
      <button type="button" className={`add-button ${className}`} onClick={() => setIsOpen(true)}>
        + {prompt}
      </button>
    )
  }

  function close() {
    setIsOpen(false)
    setValue('')
  }

  return (
    <form
      className={`add-form ${className}`}
      onSubmit={async (event) => {
        event.preventDefault()
        if (!value.trim() || isSaving || isReadOnly) return
        setIsSaving(true)
        const added = await onAdd(value.trim())
        setIsSaving(false)
        if (added) {
          setValue('')
          if (!keepOpen) setIsOpen(false)
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
    >
      <input
        autoFocus
        aria-label={label}
        placeholder={label}
        maxLength={maxLength}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <div className="actions">
        <button type="submit" className="primary" disabled={isSaving || isReadOnly || !value.trim()}>
          {isSaving ? 'Adding…' : 'Add'}
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}
