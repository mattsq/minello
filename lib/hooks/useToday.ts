'use client'

import { useSyncExternalStore } from 'react'
import { localToday } from '@/lib/dates'

/** Checks for a new day every minute, and when somebody returns to the app. */
function subscribe(onChange: () => void) {
  const timer = setInterval(onChange, 60_000)
  document.addEventListener('visibilitychange', onChange)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onChange)
  }
}

/** Today's date here, or null while rendering on the server, which may be in another time zone. */
export function useToday(): string | null {
  return useSyncExternalStore(subscribe, localToday, () => null)
}
