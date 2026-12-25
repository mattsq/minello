'use client'

import { createContext, useContext } from 'react'

/** True while the board is only a saved copy, or cannot reach the server. */
export const ReadOnlyContext = createContext(false)

/** Whether to hide or disable the controls that change something. */
export const useReadOnly = () => useContext(ReadOnlyContext)
