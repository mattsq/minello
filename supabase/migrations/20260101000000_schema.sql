-- FamilyBoard schema. Every table is protected by row-level security (RLS).
--
-- People see and change only the workspaces they belong to. The only ways into a
-- workspace are creating it or claiming an invite, and both happen in
-- ensure_workspace(). No policy lets anyone insert into workspace_members directly.

-- ============================================================================
-- Tables
-- ============================================================================

-- What fellow members see of a person. The email address is a copy of the one in
-- auth.users. The name is null until the person chooses one.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  name text check (name = btrim(name) and char_length(name) between 1 and 50)
);

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'editor' check (role in ('owner', 'editor')),
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- A pending invite. The row is deleted when it is claimed or revoked, so the same
-- person can be invited again later.
create table public.workspace_invites (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email like '%_@_%'),
  invited_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, email)
);

-- created_by is cleared, not cascaded, when an account is deleted: shared boards
-- must survive the departure of whoever made them.
create table public.boards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.lists (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  position numeric not null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.lists (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 500),
  description text check (char_length(description) <= 20000),
  due_on date,
  assignee_id uuid references public.profiles (id) on delete set null,
  is_done boolean not null default false,
  position numeric not null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- Shown in the order they were added.
create table public.checklist_items (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards (id) on delete cascade,
  text text not null check (char_length(btrim(text)) between 1 and 500),
  is_done boolean not null default false,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- What delete_item() removed, so that restore_item() can put it back. Only those two
-- functions use it. `content` holds the deleted rows of each table.
create table public.trash (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  content jsonb not null,
  deleted_by uuid not null references public.profiles (id) on delete cascade,
  deleted_at timestamptz not null default now()
);

create index on public.workspace_members (user_id);
create index on public.workspace_invites (email);
create index on public.boards (workspace_id);
create index on public.lists (board_id, position);
create index on public.cards (list_id, position);
create index on public.cards (assignee_id);
create index on public.checklist_items (card_id);

-- ============================================================================
-- Triggers
-- ============================================================================

create function public.sync_profile()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, coalesce(new.email, ''))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

create trigger sync_profile
  after insert or update of email on auth.users
  for each row execute function public.sync_profile();

create function public.touch_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  -- clock_timestamp() so that two updates in one transaction still differ
  new.updated_at = clock_timestamp();
  return new;
end;
$$;

create trigger touch_updated_at
  before update on public.cards
  for each row execute function public.touch_updated_at();

create trigger touch_updated_at
  before update on public.lists
  for each row execute function public.touch_updated_at();

-- If the last owner goes (for example, their account is deleted), the member who
-- has been there longest becomes the owner, so the workspace stays manageable.
create function public.keep_an_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'owner' and not exists (
    select 1 from public.workspace_members
    where workspace_id = old.workspace_id and role = 'owner'
  ) then
    update public.workspace_members
    set role = 'owner'
    where (workspace_id, user_id) = (
      select workspace_id, user_id from public.workspace_members
      where workspace_id = old.workspace_id
      order by created_at, user_id
      limit 1
    );
  end if;
  return null;
end;
$$;

create trigger keep_an_owner
  after delete on public.workspace_members
  for each row execute function public.keep_an_owner();

-- ============================================================================
-- Access helpers. These are security definer so that policies on
-- workspace_members can use them without recursing into themselves.
-- ============================================================================

create function public.is_workspace_member(ws uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = ws and user_id = (select auth.uid())
  );
$$;

create function public.is_workspace_owner(ws uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members
    where workspace_id = ws and user_id = (select auth.uid()) and role = 'owner'
  );
$$;

create function public.can_access_board(board uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.boards b
    join public.workspace_members m on m.workspace_id = b.workspace_id
    where b.id = board and m.user_id = (select auth.uid())
  );
$$;

create function public.can_access_list(list uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.lists l
    join public.boards b on b.id = l.board_id
    join public.workspace_members m on m.workspace_id = b.workspace_id
    where l.id = list and m.user_id = (select auth.uid())
  );
$$;

create function public.can_access_card(card uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.cards c
    join public.lists l on l.id = c.list_id
    join public.boards b on b.id = l.board_id
    join public.workspace_members m on m.workspace_id = b.workspace_id
    where c.id = card and m.user_id = (select auth.uid())
  );
$$;

create function public.shares_workspace_with(other uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members mine
    join public.workspace_members theirs using (workspace_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = other
  );
$$;

-- ============================================================================
-- Row-level security
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invites enable row level security;
alter table public.boards enable row level security;
alter table public.lists enable row level security;
alter table public.cards enable row level security;
alter table public.checklist_items enable row level security;
-- No policies: nobody reads or writes the trash directly.
alter table public.trash enable row level security;

create policy "Read your own profile and those of fellow members"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.shares_workspace_with(id));

create policy "Choose your own name"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Members read their workspaces"
  on public.workspaces for select to authenticated
  using (public.is_workspace_member(id));

create policy "Owners rename their workspaces"
  on public.workspaces for update to authenticated
  using (public.is_workspace_owner(id))
  with check (public.is_workspace_owner(id));

create policy "Members read the member list"
  on public.workspace_members for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "Owners remove other members, and editors can leave"
  on public.workspace_members for delete to authenticated
  using (
    (user_id = (select auth.uid()) and role <> 'owner')
    or (user_id <> (select auth.uid()) and public.is_workspace_owner(workspace_id))
  );

create policy "Members read invites"
  on public.workspace_invites for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "Members invite people"
  on public.workspace_invites for insert to authenticated
  with check (
    public.is_workspace_member(workspace_id) and invited_by = (select auth.uid())
  );

create policy "Members revoke invites"
  on public.workspace_invites for delete to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "Members read boards"
  on public.boards for select to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "Members create boards"
  on public.boards for insert to authenticated
  with check (
    public.is_workspace_member(workspace_id) and created_by = (select auth.uid())
  );

create policy "Members update boards"
  on public.boards for update to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

create policy "Members delete boards"
  on public.boards for delete to authenticated
  using (public.is_workspace_member(workspace_id));

create policy "Members read lists"
  on public.lists for select to authenticated
  using (public.can_access_board(board_id));

create policy "Members create lists"
  on public.lists for insert to authenticated
  with check (public.can_access_board(board_id) and created_by = (select auth.uid()));

create policy "Members update lists"
  on public.lists for update to authenticated
  using (public.can_access_board(board_id))
  with check (public.can_access_board(board_id));

create policy "Members delete lists"
  on public.lists for delete to authenticated
  using (public.can_access_board(board_id));

create policy "Members read cards"
  on public.cards for select to authenticated
  using (public.can_access_list(list_id));

create policy "Members create cards"
  on public.cards for insert to authenticated
  with check (public.can_access_list(list_id) and created_by = (select auth.uid()));

create policy "Members update cards"
  on public.cards for update to authenticated
  using (public.can_access_list(list_id))
  with check (public.can_access_list(list_id));

create policy "Members delete cards"
  on public.cards for delete to authenticated
  using (public.can_access_list(list_id));

create policy "Members read checklists"
  on public.checklist_items for select to authenticated
  using (public.can_access_card(card_id));

create policy "Members add to checklists"
  on public.checklist_items for insert to authenticated
  with check (public.can_access_card(card_id) and created_by = (select auth.uid()));

create policy "Members tick off checklist items"
  on public.checklist_items for update to authenticated
  using (public.can_access_card(card_id))
  with check (public.can_access_card(card_id));

create policy "Members delete checklist items"
  on public.checklist_items for delete to authenticated
  using (public.can_access_card(card_id));

-- ============================================================================
-- Privileges. RLS decides which rows; these decide which operations and columns.
-- created_by, workspace_id, board_id and card_id cannot be rewritten after creation.
-- ============================================================================

revoke all on all tables in schema public from public, anon, authenticated;

grant select on all tables in schema public to authenticated;
revoke all on public.trash from authenticated;
grant insert, delete on public.boards, public.lists, public.cards, public.checklist_items,
  public.workspace_invites to authenticated;
grant delete on public.workspace_members to authenticated;
grant update (name) on public.profiles, public.workspaces, public.boards to authenticated;
grant update (name, position) on public.lists to authenticated;
grant update (title, description, due_on, assignee_id, is_done, list_id, position) on public.cards
  to authenticated;
grant update (is_done) on public.checklist_items to authenticated;
grant all on all tables in schema public to service_role;

-- ============================================================================
-- Functions that the app calls
-- ============================================================================

-- Claims every invite for the caller's verified email address. If the caller then
-- belongs to no workspace, creates one. Safe to call on every visit.
create function public.ensure_workspace()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  my_email text;
  ws uuid;
begin
  if me is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  -- Two tabs opening at once must not create two workspaces.
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));

  select lower(email) into my_email
  from auth.users
  where id = me and email_confirmed_at is not null;

  with claimed as (
    delete from public.workspace_invites
    where email = my_email
    returning workspace_id
  )
  insert into public.workspace_members (workspace_id, user_id)
  select workspace_id, me from claimed
  on conflict do nothing;

  if not exists (select 1 from public.workspace_members where user_id = me) then
    insert into public.workspaces (name, created_by)
    values (coalesce(nullif(split_part(my_email, '@', 1), ''), 'My') || '''s workspace', me)
    returning id into ws;

    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws, me, 'owner');
  end if;
end;
$$;

-- Moves a card into a list, directly before another card, or to the end when
-- before_card_id is null. Runs with the caller's own rights, so RLS applies.
create function public.move_card(card_id uuid, to_list_id uuid, before_card_id uuid default null)
returns public.cards
language plpgsql set search_path = ''
as $$
declare
  next_pos numeric;
  prev_pos numeric;
  moved public.cards;
begin
  -- One move at a time per list, so that positions are never computed from stale data.
  perform 1 from public.lists where id = to_list_id for update;
  if not found then
    raise exception 'List not found' using errcode = 'P0002';
  end if;

  for attempt in 1..2 loop
    next_pos := null;
    if before_card_id is not null then
      select position into next_pos
      from public.cards
      where id = before_card_id and list_id = to_list_id and id <> move_card.card_id;
    end if;

    -- The card that will sit just above, using the same order as the app.
    select c.position into prev_pos
    from public.cards c
    where c.list_id = to_list_id
      and c.id <> move_card.card_id
      and (next_pos is null or (c.position, c.id) < (next_pos, before_card_id))
    order by c.position desc, c.id desc
    limit 1;

    exit when next_pos is null or prev_pos is null or next_pos - prev_pos > 0.000001;

    -- No room between the neighbours: space the list out and look again.
    update public.cards c
    set position = r.n
    from (
      select id, row_number() over (order by position, id) as n
      from public.cards
      where list_id = to_list_id
    ) r
    where c.id = r.id;
  end loop;

  update public.cards
  set list_id = to_list_id,
      position = case
        when next_pos is null then coalesce(prev_pos, 0) + 1
        when prev_pos is null then next_pos - 1
        else (prev_pos + next_pos) / 2
      end
  where id = move_card.card_id
  returning * into moved;

  if moved.id is null then
    raise exception 'Card not found' using errcode = 'P0002';
  end if;
  return moved;
end;
$$;

-- Moves a list directly before another list, or to the end when before_list_id is null,
-- and returns the board's lists. Boards have few lists, so it simply numbers them again.
-- Runs with the caller's own rights, so RLS applies.
create function public.move_list(list_id uuid, before_list_id uuid default null)
returns setof public.lists
language plpgsql set search_path = ''
as $$
declare
  board uuid;
begin
  select l.board_id into board from public.lists l where l.id = move_list.list_id;
  -- One move at a time per board, so that the order is never computed from stale data.
  perform 1 from public.boards where id = board for update;
  if not found then
    raise exception 'List not found' using errcode = 'P0002';
  end if;

  with others as (
    select l.id, row_number() over (order by l.position, l.id)::numeric as n
    from public.lists l
    where l.board_id = board and l.id <> move_list.list_id
  ), placed as (
    select id, n from others
    union all
    select move_list.list_id, coalesce(
      (select n - 0.5 from others where id = before_list_id),
      (select count(*) + 1 from others)
    )
  ), numbered as (
    select id, row_number() over (order by n) as n from placed
  )
  update public.lists l
  set position = numbered.n
  from numbered
  where l.id = numbered.id and l.position <> numbered.n;

  return query select l.* from public.lists l where l.board_id = board;
end;
$$;

-- Deletes a board, list or card with everything in it, and returns an id that
-- restore_item() accepts. A table that belongs to one of these must be added to both
-- functions, or "Undo" brings the item back without it.
-- Security definer because only these functions can use the trash.
create function public.delete_item(item_type text, item_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  ws uuid;
  list_ids uuid[];
  card_ids uuid[];
  trash_id uuid;
begin
  ws := case item_type
    when 'board' then (select workspace_id from public.boards where id = item_id)
    when 'list' then (
      select b.workspace_id
      from public.lists l join public.boards b on b.id = l.board_id
      where l.id = item_id
    )
    when 'card' then (
      select b.workspace_id
      from public.cards c
      join public.lists l on l.id = c.list_id
      join public.boards b on b.id = l.board_id
      where c.id = item_id
    )
  end;
  if ws is null or not public.is_workspace_member(ws) then
    raise exception 'Item not found' using errcode = 'P0002';
  end if;

  -- Lock from the top down, so that nothing can be added after it has been copied.
  perform 1 from public.boards where item_type = 'board' and id = item_id for update;
  list_ids := array(
    select id from public.lists
    where (item_type = 'board' and board_id = item_id) or (item_type = 'list' and id = item_id)
    order by id
    for update
  );
  card_ids := array(
    select id from public.cards
    where list_id = any (list_ids) or (item_type = 'card' and id = item_id)
    order by id
    for update
  );

  insert into public.trash (workspace_id, deleted_by, content)
  values (ws, auth.uid(), jsonb_build_object(
    'boards', (
      select jsonb_agg(to_jsonb(b)) from public.boards b
      where item_type = 'board' and b.id = item_id
    ),
    'lists', (select jsonb_agg(to_jsonb(l)) from public.lists l where l.id = any (list_ids)),
    'cards', (select jsonb_agg(to_jsonb(c)) from public.cards c where c.id = any (card_ids)),
    'checklist_items', (
      select jsonb_agg(to_jsonb(i)) from public.checklist_items i
      where i.card_id = any (card_ids)
    )
  ))
  returning id into trash_id;

  -- What a list or board contains is deleted by cascade.
  delete from public.boards where item_type = 'board' and id = item_id;
  delete from public.lists where item_type = 'list' and id = item_id;
  delete from public.cards where item_type = 'card' and id = item_id;

  -- "Undo" is offered for seconds, so a day is plenty.
  delete from public.trash where deleted_at < now() - interval '1 day';
  return trash_id;
end;
$$;

-- Puts back what the caller deleted. Fails if what it belonged to is gone too.
create function public.restore_item(trash_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  saved jsonb;
begin
  delete from public.trash
  where id = trash_id
    and deleted_by = (select auth.uid())
    and public.is_workspace_member(workspace_id)
  returning content into saved;
  if saved is null then
    raise exception 'Nothing to restore' using errcode = 'P0002';
  end if;

  insert into public.boards
  select * from jsonb_populate_recordset(null::public.boards, nullif(saved -> 'boards', 'null'));
  insert into public.lists
  select * from jsonb_populate_recordset(null::public.lists, nullif(saved -> 'lists', 'null'));
  insert into public.cards
  select * from jsonb_populate_recordset(null::public.cards, nullif(saved -> 'cards', 'null'));
  insert into public.checklist_items
  select * from jsonb_populate_recordset(
    null::public.checklist_items, nullif(saved -> 'checklist_items', 'null')
  );
end;
$$;

-- Supabase grants execute on new functions to everyone. Only signed-in people
-- need these, and nobody needs to call the trigger functions.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.is_workspace_member(uuid),
  public.is_workspace_owner(uuid),
  public.can_access_board(uuid),
  public.can_access_list(uuid),
  public.can_access_card(uuid),
  public.shares_workspace_with(uuid),
  public.ensure_workspace(),
  public.move_card(uuid, uuid, uuid),
  public.move_list(uuid, uuid),
  public.delete_item(text, uuid),
  public.restore_item(uuid)
to authenticated;

-- ============================================================================
-- Realtime
-- ============================================================================

alter publication supabase_realtime add table
  public.boards, public.lists, public.cards, public.checklist_items;
