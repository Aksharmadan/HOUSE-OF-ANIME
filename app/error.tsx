'use client'
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="empty">
      <h1>Store unavailable</h1>
      <p>We couldn’t load this page. Check your orders before repeating a purchase.</p>
      <button className="primary" onClick={reset}>
        Try again
      </button>
      <a href="/account">Order history</a>
    </main>
  )
}
