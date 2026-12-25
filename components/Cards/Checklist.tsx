'use client'

import type { ChecklistItem } from '@/lib/db/types'
import { useReadOnly } from '@/lib/hooks/useReadOnly'
import LinkedText from './LinkedText'

export interface ChecklistActions {
  onAdd: (text: string) => Promise<boolean>
  onSetDone: (id: string, isDone: boolean) => void
  onDelete: (id: string) => void
}

interface ChecklistProps extends Pick<ChecklistActions, 'onSetDone' | 'onDelete'> {
  items: ChecklistItem[]
  /** What is typed for the next item. */
  newItem: string
  onNewItemChange: (text: string) => void
  /** The form that adds the item. It cannot be here, inside the card's own form. */
  addFormId: string
  isDisabled: boolean
}

/** A card's checklist. Unlike the rest of the card, its changes are saved at once. */
export default function Checklist({
  items,
  newItem,
  onNewItemChange,
  addFormId,
  isDisabled: isCardGone,
  onSetDone,
  onDelete,
}: ChecklistProps) {
  const isReadOnly = useReadOnly()
  const isDisabled = isCardGone || isReadOnly
  const doneCount = items.filter((item) => item.is_done).length

  return (
    <fieldset className="checklist" disabled={isDisabled}>
      <legend>
        Checklist{items.length > 0 && ` (${doneCount} of ${items.length} done)`}
      </legend>
      <ul>
        {items.map((item) => (
          <li key={item.id} data-testid="checklist-item">
            <label>
              <input
                type="checkbox"
                checked={item.is_done}
                onChange={(event) => onSetDone(item.id, event.target.checked)}
              />
              <span>
                <LinkedText text={item.text} />
              </span>
            </label>
            <button
              type="button"
              className="quiet"
              aria-label={`Remove item ${item.text}`}
              onClick={() => onDelete(item.id)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className="checklist-add">
        <input
          form={addFormId}
          aria-label="New item"
          placeholder="Add an item"
          enterKeyHint="done"
          maxLength={500}
          value={newItem}
          onChange={(event) => onNewItemChange(event.target.value)}
        />
        <button
          type="submit"
          form={addFormId}
          disabled={!newItem.trim()}
          // Keeps the cursor, and the phone's keyboard, in the text field.
          onMouseDown={(event) => event.preventDefault()}
        >
          Add item
        </button>
      </div>
    </fieldset>
  )
}
