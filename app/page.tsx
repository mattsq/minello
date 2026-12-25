import { redirect } from 'next/navigation'

export default function HomePage() {
  // proxy.ts sends anyone who is not logged in on to /login
  redirect('/app/boards')
}
