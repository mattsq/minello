'use client'

import { useRef, useState } from 'react'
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
  const input = useRef<HTMLInputElement>(null)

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
        const submitted = value.trim()
        setIsSaving(true)
        // Empty the field at once, so that the next one can be typed while this one is saved.
        if (keepOpen) {
          setValue('')
          input.current?.focus()
        }
        const added = await onAdd(submitted)
        setIsSaving(false)
        if (added && !keepOpen) close()
        if (!added && keepOpen) {
          setValue((typed) => [submitted, typed].filter(Boolean).join(' '))
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
    >
      <input
        ref={input}
        autoFocus
        aria-label={label}
        placeholder={label}
        maxLength={maxLength}
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      <div className="actions">
        <button
          type="submit"
          className="primary"
          disabled={isSaving || isReadOnly || !value.trim()}
          // Keeps the cursor in the field, so that a phone's keyboard stays open.
          onMouseDown={(event) => event.preventDefault()}
        >
          {isSaving ? 'Adding…' : 'Add'}
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  )
}
