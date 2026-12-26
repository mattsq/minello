'use client'

import { useEffect, useRef, useState } from 'react'
import type { Card, CardEdits, ChecklistItem, List, Member } from '@/lib/db/types'
import { DISCARD_QUESTION } from '@/lib/hooks/useOpenCard'
import { useReadOnly } from '@/lib/hooks/useReadOnly'
import { splitLinks } from '@/lib/links'
import Checklist, { type ChecklistActions } from './Checklist'
import { ExternalLink } from './LinkedText'

interface CardDialogProps {
  /** The card as it is now, or undefined once somebody has deleted it. */
  card: Card | undefined
  lists: List[]
  members: Member[]
  checklist: ChecklistItem[]
  checklistActions: ChecklistActions
  /** Says why the last save failed. The page behind the dialog cannot show it. */
  error: string | null
  onSave: (edits: Partial<CardEdits>) => Promise<boolean>
  onDelete: () => Promise<boolean>
  /** Says whether closing now would lose something. */
  onEditsChange: (hasEdits: boolean) => void
  onClose: () => void
}

/** Each edited field: the new value, and the value it had when editing began. */
type Draft = { [Key in keyof CardEdits]?: { value: CardEdits[Key]; before: CardEdits[Key] } }

export default function CardDialog({
  card: liveCard,
  lists,
  members,
  checklist,
  checklistActions,
  error,
  onSave,
  onDelete,
  onEditsChange,
  onClose,
}: CardDialogProps) {
  const isReadOnly = useReadOnly()
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<Draft>({})
  const [newItem, setNewItem] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  // Whether the mouse has been pressed on the dialog itself, and not only to open it.
  const isPressed = useRef(false)

  // Keep showing the last version if the card is deleted, so nobody loses what they typed.
  const [lastCard, setLastCard] = useState(liveCard)
  if (liveCard && liveCard !== lastCard) setLastCard(liveCard)
  const card = liveCard ?? lastCard

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  const keys = Object.keys(draft) as (keyof CardEdits)[]
  const edited = keys.filter((key) => draft[key]!.value !== card?.[key])
  const hasEdits = edited.length > 0 || newItem.trim() !== ''

  useEffect(() => {
    onEditsChange(hasEdits)
    return () => onEditsChange(false)
  }, [hasEdits, onEditsChange])

  if (!card) return null

  // Fields that were not edited show the live value, so other people's edits appear at once.
  const value = <Key extends keyof CardEdits>(key: Key): CardEdits[Key] =>
    draft[key] ? (draft[key]!.value as CardEdits[Key]) : card[key]

  const edit = <Key extends keyof CardEdits>(key: Key, next: CardEdits[Key]) =>
    setDraft((previous) => ({
      ...previous,
      [key]: { value: next, before: previous[key] ? previous[key]!.before : card[key] },
    }))

  const conflicts = edited.filter((key) => draft[key]!.before !== card[key])

  // If the connection drops during an edit, let people finish it and save it later.
  const isLocked = isReadOnly && !hasEdits

  /**
   * The second half of a double click on a card lands on the dialog that the first half
   * opened. Ignore it, or it closes the dialog again, or presses whatever is there.
   */
  function ignoreDoubleClick(event: React.MouseEvent) {
    if (event.type === 'mousedown' && event.detail <= 1) isPressed.current = true
    if (isPressed.current || event.detail <= 1) return
    event.preventDefault()
    event.stopPropagation()
  }

  function mayClose() {
    return !hasEdits || window.confirm(DISCARD_QUESTION)
  }

  async function addItem() {
    const text = newItem.trim()
    if (!text) return true
    // Cleared first, so that the next item can be typed while this one is saved.
    setNewItem('')
    const isAdded = await checklistActions.onAdd(text)
    if (!isAdded) setNewItem((typed) => [text, typed].filter(Boolean).join(' '))
    return isAdded
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    const edits = Object.fromEntries(edited.map((key) => [key, draft[key]!.value]))
    if (!hasEdits) return onClose()
    setIsBusy(true)
    // Somebody who typed an item and then pressed Save wants that item too.
    const isSaved = (await addItem()) && (edited.length === 0 || (await onSave(edits)))
    setIsBusy(false)
    if (isSaved) onClose()
  }

  async function remove() {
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
  const links = splitLinks(value('description') ?? '').filter((part) => part.href)

  return (
    <dialog
      ref={dialog}
      aria-labelledby="card-dialog-title"
      onClose={onClose}
      onCancel={(event) => {
        if (!mayClose()) event.preventDefault()
      }}
      onMouseDownCapture={ignoreDoubleClick}
      onClickCapture={ignoreDoubleClick}
      onMouseDown={(event) => {
        // The dialog itself is only hit outside the form, on the backdrop.
        if (event.target === dialog.current && mayClose()) onClose()
      }}
    >
      <form
        id="add-item"
        onSubmit={(event) => {
          event.preventDefault()
          void addItem()
        }}
      />
      <form className="card-form" onSubmit={save}>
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
        {links.length > 0 && (
          <ul className="links" aria-label="Links in the description">
            {links.map(({ text, href }, index) => (
              <li key={index}>
                <ExternalLink href={href!}>{text}</ExternalLink>
              </li>
            ))}
          </ul>
        )}
        <Checklist
          items={checklist}
          newItem={newItem}
          onNewItemChange={setNewItem}
          addFormId="add-item"
          isDisabled={!liveCard}
          onSetDone={checklistActions.onSetDone}
          onDelete={checklistActions.onDelete}
        />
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
                {members.some(({ id, name }) => id !== member.id && name === member.name)
                  ? `${member.name} (${member.email})`
                  : member.name}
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
