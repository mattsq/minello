'use client'

import { useEffect } from 'react'
import { keepSavedBoards } from '@/lib/savedBoards'

/** Removes this device's copies of boards that were deleted or that we can no longer see. */
export default function KeepSavedBoards({ ids }: { ids: string[] }) {
  useEffect(() => keepSavedBoards(ids), [ids])
  return null
}
