-- Sample data for `supabase db reset`. Log in as sam@example.com or alex@example.com;
-- the login email arrives at http://localhost:54324.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new)
values
  ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated',
   'authenticated', 'sam@example.com', now(), now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated',
   'authenticated', 'alex@example.com', now(), now(), now(), '', '', '', '');

-- Alex has not chosen a name yet.
update public.profiles set name = 'Sam' where email = 'sam@example.com';

insert into public.workspaces (id, name, created_by) values
  ('00000000-0000-0000-0000-000000000001', 'Family', '00000000-0000-0000-0000-00000000000a');

insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner'),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'editor');

insert into public.boards (id, workspace_id, name) values
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'Family tasks');

insert into public.lists (id, board_id, name, position) values
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000002', 'To do', 1),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000002', 'Doing', 2),
  ('00000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000002', 'Done', 3);

insert into public.cards (list_id, title, description, position, due_on, assignee_id) values
  ('00000000-0000-0000-0000-000000000011', 'Plan family dinner', 'Menu and shopping list', 1,
   current_date + 2, '00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-000000000011', 'Fix the kitchen tap', null, 2, null, null),
  ('00000000-0000-0000-0000-000000000012', 'Tidy the garage', 'Clear out old boxes', 1, null,
   '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-000000000013', 'Pay the electricity bill', null, 1, null, null);

update public.cards set is_done = true where title = 'Pay the electricity bill';

insert into public.checklist_items (card_id, text, is_done, created_at)
select id, item, item = 'Choose a day', now() + n * interval '1 second'
from public.cards, unnest(array['Choose a day', 'Buy vegetables', 'Invite grandma']) with ordinality as t (item, n)
where title = 'Plan family dinner';
