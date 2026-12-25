'use client'

import { useEffect, useRef, useState } from 'react'
import type { Card, CardEdits, List, Member } from '@/lib/db/types'
import { useReadOnly } from '@/lib/hooks/useReadOnly'

interface CardDialogProps {
  /** The card as it is now, or undefined once somebody has deleted it. */
  card: Card | undefined
  lists: List[]
  members: Member[]
  /** Says why the last save failed. The page behind the dialog cannot show it. */
  error: string | null
  onSave: (edits: Partial<CardEdits>) => Promise<boolean>
  onDelete: () => Promise<boolean>
  onClose: () => void
}

/** Each edited field: the new value, and the value it had when editing began. */
type Draft = { [Key in keyof CardEdits]?: { value: CardEdits[Key]; before: CardEdits[Key] } }

export default function CardDialog({
  card: liveCard,
  lists,
  members,
  error,
  onSave,
  onDelete,
  onClose,
}: CardDialogProps) {
  const isReadOnly = useReadOnly()
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<Draft>({})
  const [isBusy, setIsBusy] = useState(false)

  // Keep showing the last version if the card is deleted, so nobody loses what they typed.
  const [lastCard, setLastCard] = useState(liveCard)
  if (liveCard && liveCard !== lastCard) setLastCard(liveCard)
  const card = liveCard ?? lastCard

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  if (!card) return null

  // Fields that were not edited show the live value, so other people's edits appear at once.
  const value = <Key extends keyof CardEdits>(key: Key): CardEdits[Key] =>
    draft[key] ? (draft[key]!.value as CardEdits[Key]) : card[key]

  const edit = <Key extends keyof CardEdits>(key: Key, next: CardEdits[Key]) =>
    setDraft((previous) => ({
      ...previous,
      [key]: { value: next, before: previous[key] ? previous[key]!.before : card[key] },
    }))

  const keys = Object.keys(draft) as (keyof CardEdits)[]
  const edited = keys.filter((key) => draft[key]!.value !== card[key])
  const conflicts = edited.filter((key) => draft[key]!.before !== card[key])

  // If the connection drops during an edit, let people finish it and save it later.
  const isLocked = isReadOnly && edited.length === 0

  function mayClose() {
    return edited.length === 0 || window.confirm('Discard your changes to this card?')
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const edits = Object.fromEntries(edited.map((key) => [key, draft[key]!.value]))
    if (edited.length === 0) return onClose()
    setIsBusy(true)
    const isSaved = await onSave(edits)
    setIsBusy(false)
    if (isSaved) onClose()
  }

  async function remove() {
    if (!window.confirm(`Delete the card "${card!.title}"?`)) return
    setIsBusy(true)
    const isDeleted = await onDelete()
    setIsBusy(false)
    if (isDeleted) onClose()
  }

  const names: Record<keyof CardEdits, string> = {
    title: 'title',
    description: 'description',
    due_on: 'due date',
    assignee_id: 'assignee',
    list_id: 'list',
  }
  const assigneeId = value('assignee_id')

  return (
    <dialog
      ref={dialog}
      aria-labelledby="card-dialog-title"
      onClose={onClose}
      onCancel={(event) => {
        if (!mayClose()) event.preventDefault()
      }}
      onMouseDown={(event) => {
        // The dialog itself is only hit outside the form, on the backdrop.
        if (event.target === dialog.current && mayClose()) onClose()
      }}
    >
      <form onSubmit={save}>
        <h2 id="card-dialog-title">Edit card</h2>

        {!liveCard && (
          <p className="notice error" role="alert">
            Somebody deleted this card. Copy anything that you want to keep.
          </p>
        )}
        {liveCard && conflicts.length > 0 && (
          <p className="notice" role="alert">
            Somebody else just changed the {conflicts.map((key) => names[key]).join(' and ')}. Saving
            replaces their version with yours.
          </p>
        )}
        {isReadOnly && (
          <p className="notice">
            {isLocked
              ? 'You are offline, so you cannot change this card.'
              : 'You are offline. Keep this open, and save when you are connected again.'}
          </p>
        )}
        {error && (
          <p className="notice error" role="alert">
            {error}
          </p>
        )}

        <label>
          Title
          <input
            required
            maxLength={500}
            readOnly={isLocked}
            value={value('title')}
            onChange={(event) => edit('title', event.target.value)}
          />
        </label>
        <label>
          Description
          <textarea
            rows={5}
            maxLength={20000}
            readOnly={isLocked}
            value={value('description') ?? ''}
            onChange={(event) => edit('description', event.target.value || null)}
          />
        </label>
        <div className="field-row">
          <label>
            Due date
            <input
              type="date"
              disabled={isLocked}
              value={value('due_on') ?? ''}
              onChange={(event) => edit('due_on', event.target.value || null)}
            />
          </label>
          <label>
            List
            <select
              disabled={isLocked}
              value={value('list_id')}
              onChange={(event) => edit('list_id', event.target.value)}
            >
              {lists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Assignee
          <select
            disabled={isLocked}
            value={assigneeId ?? ''}
            onChange={(event) => edit('assignee_id', event.target.value || null)}
          >
            <option value="">Nobody</option>
            {assigneeId && !members.some((member) => member.id === assigneeId) && (
              <option value={assigneeId}>Former member</option>
            )}
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.email}
              </option>
            ))}
          </select>
        </label>

        <div className="actions">
          <button
            type="submit"
            className="primary"
            disabled={isBusy || isReadOnly || !liveCard || !value('title').trim()}
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              if (mayClose()) onClose()
            }}
          >
            {isLocked ? 'Close' : 'Cancel'}
          </button>
          <button
            type="button"
            className="danger"
            disabled={isBusy || isReadOnly || !liveCard}
            onClick={remove}
          >
            Delete
          </button>
        </div>
      </form>
    </dialog>
  )
}
