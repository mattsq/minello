import { createClient } from '@supabase/supabase-js'
import {
  addMember,
  admin,
  createBoard,
  expect,
  must,
  test,
  uniqueEmail,
} from '../fixtures'

// These talk to the API directly, as an attacker would, so the database rules are
// tested without the interface in front of them.

const TABLES = [
  'profiles',
  'workspaces',
  'workspace_members',
  'workspace_invites',
  'boards',
  'lists',
  'cards',
  'checklist_items',
] as const

test('an outsider sees "no access" for a board', async ({ person }) => {
  const [owner, outsider] = [await person('owner'), await person('outsider')]
  const board = await createBoard(owner, { 'To do': ['Secret'] })
  const page = await outsider.openPage()
  for (const path of [board.path, `/app/board/${crypto.randomUUID()}`, '/app/board/nonsense']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: "You don't have access" })).toBeVisible()
  }
})

test('an outsider can neither read, change nor join a workspace', async ({ person }) => {
  const [owner, outsider] = [await person('owner'), await person('outsider')]
  const board = await createBoard(owner, { 'To do': ['Secret'] })
  const [workspace, list, card] = [board.workspaceId, board.lists['To do'], board.cards.Secret]
  must(
    await owner.db
      .from('workspace_invites')
      .insert({ workspace_id: workspace, email: uniqueEmail('someone') })
      .select()
  )
  const item = must(
    await owner.db.from('checklist_items').insert({ card_id: card.id, text: 'Item' }).select().single()
  )
  const { db } = outsider

  for (const table of TABLES.filter((name) => name !== 'profiles')) {
    expect(must(await db.from(table).select()), table).toEqual([])
  }
  expect(must(await db.from('profiles').select('id'))).toEqual([{ id: outsider.id }])

  const attempts = {
    join: db.from('workspace_members').insert({ workspace_id: workspace, user_id: outsider.id }),
    inviteSelf: db.from('workspace_invites').insert({ workspace_id: workspace, email: outsider.email }),
    addBoard: db.from('boards').insert({ workspace_id: workspace, name: 'x' }),
    addList: db.from('lists').insert({ board_id: board.id, name: 'x', position: 9 }),
    addCard: db.from('cards').insert({ list_id: list.id, title: 'x', position: 9 }),
    addChecklistItem: db.from('checklist_items').insert({ card_id: card.id, text: 'x' }),
    moveCard: db.rpc('move_card', { card_id: card.id, to_list_id: list.id }),
    moveList: db.rpc('move_list', { list_id: list.id }),
    deleteBoard: db.rpc('delete_item', { item_type: 'board', item_id: board.id }),
    deleteList: db.rpc('delete_item', { item_type: 'list', item_id: list.id }),
    deleteCard: db.rpc('delete_item', { item_type: 'card', item_id: card.id }),
  }
  for (const [name, attempt] of Object.entries(attempts)) {
    expect((await attempt).error, name).not.toBeNull()
  }

  // Updates and deletes of rows that one cannot see succeed, but touch nothing
  await db.from('cards').update({ title: 'x' }).eq('id', card.id)
  await db.from('checklist_items').update({ is_done: true }).eq('id', item.id)
  await db.from('checklist_items').delete().eq('id', item.id)
  await db.from('cards').delete().eq('id', card.id)
  await db.from('boards').delete().eq('id', board.id)
  await db.from('workspace_members').delete().eq('user_id', owner.id)
  expect(must(await owner.db.from('cards').select('title'))).toEqual([{ title: 'Secret' }])
  expect(must(await owner.db.from('checklist_items').select('is_done'))).toEqual([{ is_done: false }])
})

test('only the person who deleted something can restore it, while they are a member', async ({
  person,
}) => {
  const [owner, member] = [await person('owner'), await person('member')]
  const board = await createBoard(owner, { 'To do': ['Card'] })
  await addMember(board.workspaceId, member)
  const trashId = must(
    await member.db.rpc('delete_item', { item_type: 'card', item_id: board.cards.Card.id })
  )

  expect((await member.db.from('trash').select()).error).not.toBeNull()
  expect((await owner.db.rpc('restore_item', { trash_id: trashId })).error).not.toBeNull()
  must(await owner.db.from('workspace_members').delete().eq('user_id', member.id).select())
  expect((await member.db.rpc('restore_item', { trash_id: trashId })).error).not.toBeNull()
  expect(must(await owner.db.from('cards').select())).toEqual([])

  await addMember(board.workspaceId, member)
  expect((await member.db.rpc('restore_item', { trash_id: trashId })).error).toBeNull()
  // The very same card, still credited to whoever made it
  expect(must(await owner.db.from('cards').select())).toEqual([board.cards.Card])
})

test('a removed member cannot get back in', async ({ person }) => {
  const [owner, member] = [await person('owner'), await person('member')]
  const board = await createBoard(owner, {})
  await addMember(board.workspaceId, member)
  expect(must(await member.db.from('boards').select())).toHaveLength(1)

  must(await owner.db.from('workspace_members').delete().eq('user_id', member.id).select())
  const rejoin = await member.db
    .from('workspace_members')
    .insert({ workspace_id: board.workspaceId, user_id: member.id })
  expect(rejoin.error).not.toBeNull()
  expect(must(await member.db.from('boards').select())).toEqual([])
})

test('an editor cannot take over the workspace', async ({ person }) => {
  const [owner, editor] = [await person('owner'), await person('editor')]
  const board = await createBoard(owner, {})
  await addMember(board.workspaceId, editor)
  const { db } = editor

  const promote = await db
    .from('workspace_members')
    .update({ role: 'owner' } as never)
    .eq('user_id', editor.id)
  expect(promote.error).not.toBeNull()
  await db.from('workspace_members').delete().eq('user_id', owner.id)
  await db.from('workspaces').update({ name: 'Mine' }).eq('id', board.workspaceId)

  const members = must(await admin.from('workspace_members').select().eq('workspace_id', board.workspaceId))
  expect(members.find(({ user_id }) => user_id === owner.id)?.role).toBe('owner')
  expect(members.find(({ user_id }) => user_id === editor.id)?.role).toBe('editor')
  expect(must(await owner.db.from('workspaces').select('name').single()).name).not.toBe('Mine')
})

test('people can change their own name, and nothing else in a profile', async ({ person }) => {
  const [owner, member] = [await person('owner'), await person('member')]
  const board = await createBoard(owner, {})
  await addMember(board.workspaceId, member)
  const rename = (id: string, name: string) =>
    member.db.from('profiles').update({ name }).eq('id', id).select('name')

  expect(must(await rename(member.id, 'Mo'))).toEqual([{ name: 'Mo' }])
  // A fellow member's profile can be read, but an update touches nothing
  expect(must(await rename(owner.id, 'Hacked'))).toEqual([])
  for (const name of ['', '   ', ' Mo', 'x'.repeat(51)]) {
    expect((await rename(member.id, name)).error, `"${name}"`).not.toBeNull()
  }
  // An invite is claimed by email address, so a copy of it must not be editable either
  const newEmail = await member.db.from('profiles').update({ email: owner.email }).eq('id', member.id)
  expect(newEmail.error).not.toBeNull()
})

test('nobody can sign their work as someone else', async ({ person }) => {
  const [owner, member] = [await person('owner'), await person('member')]
  const board = await createBoard(owner, { 'To do': ['Card'] })
  await addMember(board.workspaceId, member)
  const forged = await member.db
    .from('cards')
    .insert({ list_id: board.lists['To do'].id, title: 'x', position: 2, created_by: owner.id })
  expect(forged.error).not.toBeNull()
  const rewritten = await member.db
    .from('cards')
    .update({ created_by: member.id })
    .eq('id', board.cards.Card.id)
  expect(rewritten.error).not.toBeNull()
})

test('someone who is not logged in gets nothing', async ({ person }) => {
  await createBoard(await person('owner'), { 'To do': ['Secret'] })
  const anonymous = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  for (const table of TABLES) {
    expect((await anonymous.from(table).select()).error, table).not.toBeNull()
  }
  expect((await anonymous.rpc('ensure_workspace')).error).not.toBeNull()
})

test('an unverified email address cannot log in, so it cannot claim invites', async () => {
  const { data, error } = await createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } }
  ).auth.signUp({ email: uniqueEmail('unverified'), password: crypto.randomUUID() })
  expect(error).toBeNull()
  expect(data.session).toBeNull()
})

test('first visits in several tabs make one workspace', async ({ person }) => {
  const { db } = await person('eager')
  await Promise.all(Array.from({ length: 5 }, () => db.rpc('ensure_workspace')))
  expect(must(await db.from('workspaces').select())).toHaveLength(1)
})

test('shared work survives when an account is deleted', async ({ person }) => {
  const [owner, member] = [await person('owner'), await person('member')]
  const board = await createBoard(owner, { 'To do': ['Card'] })
  await addMember(board.workspaceId, member)
  must(await member.db.from('cards').update({ assignee_id: owner.id }).eq('id', board.cards.Card.id).select())

  must(await admin.auth.admin.deleteUser(owner.id))
  expect(must(await member.db.from('cards').select('title, assignee_id, created_by'))).toEqual([
    { title: 'Card', assignee_id: null, created_by: null },
  ])
  // The remaining member takes over, so the workspace can still be managed
  expect(must(await member.db.from('workspace_members').select('role'))).toEqual([{ role: 'owner' }])
})

test('repeated moves between the same neighbours keep their order', async ({ person }) => {
  const owner = await person('owner')
  const titles = ['Top', 'X', 'Y', 'Bottom']
  const board = await createBoard(owner, { 'To do': titles })
  const list = board.lists['To do'].id
  const { X, Y } = board.cards

  // Each move halves the gap, so without making room it would run out
  for (let round = 0; round < 30; round++) {
    const [move, before] = round % 2 ? [Y, X] : [X, Y]
    must(
      await owner.db.rpc('move_card', { card_id: move.id, to_list_id: list, before_card_id: before.id })
    )
    const order = must(await owner.db.from('cards').select('title, position').order('position'))
    const pair = round % 2 ? ['Y', 'X'] : ['X', 'Y']
    expect(order.map(({ title }) => title)).toEqual(['Top', ...pair, 'Bottom'])
    expect(new Set(order.map(({ position }) => position)).size).toBe(4)
  }
})
