import LoginForm from './LoginForm'

export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const { error } = await searchParams
  return (
    <main className="login">
      <h1>FamilyBoard</h1>
      <LoginForm linkFailed={error === 'link'} />
    </main>
  )
}
