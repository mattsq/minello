'use client'

import { useEffect, useRef, useState } from 'react'

interface MenuProps {
  /** What the button is for, such as "Options for list To do". */
  label: string
  /** The menu's buttons. Pressing any of them closes the menu. */
  children: React.ReactNode
}

/** A "⋯" button that opens a short list of actions. */
export default function Menu({ label, children }: MenuProps) {
  const [isOpen, setIsOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!isOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setIsOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setIsOpen(false)
      toggle.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen])

  return (
    <div ref={menu} className="menu">
      <button
        ref={toggle}
        type="button"
        className="quiet"
        aria-label={label}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        ⋯
      </button>
      {isOpen && (
        <div className="menu-items" onClick={() => setIsOpen(false)}>
          {children}
        </div>
      )}
    </div>
  )
}
