'use client'

import { useSyncExternalStore } from 'react'

const KEY = 'hide-finished'

function subscribe(onChange: () => void) {
  // "storage" covers other tabs, and KEY covers this one.
  window.addEventListener('storage', onChange)
  window.addEventListener(KEY, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(KEY, onChange)
  }
}

function setHideFinished(hide: boolean) {
  localStorage.setItem(KEY, String(hide))
  window.dispatchEvent(new Event(KEY))
}

/** Whether to hide finished cards. Remembered on this device, for every board. */
export function useHideFinished() {
  const hideFinished = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(KEY) === 'true',
    () => false
  )
  return [hideFinished, setHideFinished] as const
}
