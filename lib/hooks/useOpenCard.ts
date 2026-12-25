'use client'

import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'

export const DISCARD_QUESTION = 'Discard your changes to this card?'

const cardInAddress = () => new URLSearchParams(window.location.search).get('card')

/**
 * Keeps the open card in the address, as "?card=<id>". The phone's Back button then
 * closes the card instead of leaving the board, and a card can be linked to.
 */
export function useOpenCard() {
  const linkedCardId = useSearchParams().get('card')
  // Not read from the address after this, so that Back can be refused to keep edits.
  const [openCardId, setOpenCardId] = useState(linkedCardId)
  const [hasEdits, setHasEdits] = useState(false)

  useEffect(() => {
    const { pathname } = window.location

    function onBackOrForward() {
      const id = cardInAddress()
      if (id === openCardId || window.location.pathname !== pathname) return
      if (hasEdits && !window.confirm(DISCARD_QUESTION)) window.history.forward()
      else setOpenCardId(id)
    }
    window.addEventListener('popstate', onBackOrForward)
    return () => window.removeEventListener('popstate', onBackOrForward)
  }, [openCardId, hasEdits])

  // On a card opened by a link, Back leaves the board at once, before we could ask about
  // edits. So once there are some, add the step that opening the card here would have added.
  useEffect(() => {
    if (!hasEdits || !openCardId || window.history.state?.openedCard) return
    window.history.replaceState(null, '', window.location.pathname)
    window.history.pushState({ openedCard: true }, '', `?card=${openCardId}`)
  }, [hasEdits, openCardId])

  // Closing or reloading the page
  useEffect(() => {
    if (!hasEdits) return
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onUnload)
    return () => window.removeEventListener('beforeunload', onUnload)
  }, [hasEdits])

  function openCard(id: string) {
    // A double click must not add two steps for Back to undo.
    if (cardInAddress() === id) return
    window.history.pushState({ openedCard: true }, '', `?card=${id}`)
    setOpenCardId(id)
  }

  function closeCard() {
    if (!cardInAddress()) return
    setOpenCardId(null)
    if (window.history.state?.openedCard) window.history.back()
    // Arrived by a link, so there is no board without the card to go back to.
    else window.history.replaceState(null, '', window.location.pathname)
  }

  return { openCardId, openCard, closeCard, setHasEdits }
}
