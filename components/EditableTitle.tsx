'use client'

import { useState } from 'react'

interface EditableTitleProps {
  as: 'h1' | 'h2'
  value: string
  /** What is being named, for screen readers: "Board", "List" or "Workspace". */
  label: string
  onSave: (value: string) => Promise<boolean>
}

/** A heading that turns into a text field when pressed. */
export default function EditableTitle({ as: Heading, value, label, onSave }: EditableTitleProps) {
  const [draft, setDraft] = useState<string | null>(null)

  async function save() {
    const name = draft?.trim()
    if (!name || name === value || (await onSave(name))) setDraft(null)
  }

  if (draft !== null) {
    return (
      <form
        className="title-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <input
          autoFocus
          aria-label={`${label} name`}
          maxLength={200}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={() => void save()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setDraft(null)
          }}
        />
      </form>
    )
  }

  return (
    <Heading className="title">
      <button type="button" title={`Rename ${label.toLowerCase()}`} onClick={() => setDraft(value)}>
        {value}
      </button>
    </Heading>
  )
}
