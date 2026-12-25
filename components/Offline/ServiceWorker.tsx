'use client'

import { useEffect } from 'react'

/** Installs public/sw.js, which makes the app open without a connection. */
export default function ServiceWorker() {
  useEffect(() => {
    // Development builds change all the time, so a saved copy would only get in the way.
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return
    navigator.serviceWorker.register(`/sw.js?build=${process.env.BUILD_ID}`).catch(console.error)
  }, [])
  return null
}
