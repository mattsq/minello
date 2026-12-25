'use client'

import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useOnline } from '@/lib/hooks/useOnline'

/** Shows a message with an "Undo" button. `undo` returns whether it worked. */
type OfferUndo = (message: string, undo: () => Promise<boolean>) => void

const UndoContext = createContext<OfferUndo>(() => {})

export const useOfferUndo = () => useContext(UndoContext)

const SHOWN_FOR_MS = 10_000

interface Offer {
  message: string
  undo: () => Promise<boolean>
  status: 'offered' | 'undoing' | 'failed'
}

/** Holds the latest offer to undo. It sits above the pages, so it survives moving between them. */
export function UndoProvider({ children }: { children: React.ReactNode }) {
  const isOnline = useOnline()
  const [offer, setOffer] = useState<Offer | null>(null)
  const offerUndo = useCallback<OfferUndo>(
    (message, undo) => setOffer({ message, undo, status: 'offered' }),
    []
  )

  useEffect(() => {
    if (!offer || offer.status === 'undoing') return
    const timer = setTimeout(() => setOffer(null), SHOWN_FOR_MS)
    return () => clearTimeout(timer)
  }, [offer])

  async function undo(accepted: Offer) {
    const undoing: Offer = { ...accepted, status: 'undoing' }
    setOffer(undoing)
    const isUndone = await accepted.undo().catch(() => false)
    // Leave a newer offer alone.
    setOffer((current) => {
      if (current !== undoing) return current
      return isUndone ? null : { ...accepted, status: 'failed' }
    })
  }

  return (
    <UndoContext value={offerUndo}>
      {children}
      <div className="undo" role="status">
        {offer && (
          <div className="undo-message">
            <span>
              {offer.status === 'failed' ? 'Could not undo. Please try again.' : offer.message}
            </span>
            <button
              type="button"
              disabled={offer.status === 'undoing' || !isOnline}
              onClick={() => void undo(offer)}
            >
              Undo
            </button>
            <button
              type="button"
              className="quiet"
              aria-label="Dismiss"
              onClick={() => setOffer(null)}
            >
              ×
            </button>
          </div>
        )}
      </div>
    </UndoContext>
  )
}
