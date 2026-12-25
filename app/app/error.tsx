'use client'

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="message-page">
      <h1>Something went wrong</h1>
      <p>The page could not be loaded. Check your connection, then try again.</p>
      <button type="button" className="primary" onClick={reset}>
        Try again
      </button>
    </div>
  )
}
