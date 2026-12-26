# FamilyBoard

A small Trello-like board for families. It installs on a phone as a web app (PWA), and
it is built with Next.js and Supabase.

- Boards, lists and cards, with descriptions, checklists, due dates and assignees
- Tick cards off, and hide the finished ones
- Drag cards with a mouse, a finger (press and hold) or the keyboard (Space, then arrows)
- Drag a list by its name, or move it from its ⋯ menu
- Search the cards of a board
- Undo deleting a card, list or board
- Changes by other people appear live
- My tasks shows the cards assigned to you on every board, soonest first
- Everyone chooses the name that the others see
- Without a connection, boards opened before on the device can still be read
- Light or dark, following the device
- Log in with an emailed link or code, with no passwords
- Invite people by email address; each workspace is private to its members

[CLAUDE.md](./CLAUDE.md) holds the design decisions.

## Run it locally

You need Node.js 22 or later, [pnpm](https://pnpm.io) and Docker.

```bash
pnpm install
pnpm db:start                          # local Supabase, with sample data
pnpm --silent db:env > .env.local      # its address and keys
pnpm dev                               # http://localhost:3000
```

Log in as `sam@example.com` or `alex@example.com`. Emails do not leave your computer:
read them at <http://localhost:54324>.

| Command | What it does |
| --- | --- |
| `pnpm db:reset` | Rebuilds the local database from `supabase/`, with the sample data |
| `pnpm db:types` | Regenerates `lib/db/database.types.ts`; run it after a schema change |
| `pnpm db:stop` | Stops the local Supabase |
| `pnpm typecheck`, `pnpm lint` | Static checks |

## Tests

```bash
pnpm exec playwright install chromium webkit  # once
pnpm test:e2e
```

The tests need the local Supabase and `.env.local` from above. They refuse to run
against any other database, and they fail rather than skip when it is missing. If no
server is running on port 3000, they build and start the app themselves; if one is
running, they use it.

| File | Covers |
| --- | --- |
| `auth.spec.ts` | Logging in by link and by code, logging out |
| `board.spec.ts` | Boards, lists, cards, search, live updates, clashing edits |
| `card.spec.ts` | Finished cards, checklists, links, the Back button |
| `drag.spec.ts` | Dragging cards and lists with a mouse, moving them without one |
| `undo.spec.ts` | Undoing deletions |
| `hurry.spec.ts` | Double clicks, and changes made faster than the connection can save them |
| `phone.spec.ts` | Dragging and scrolling by touch, fitting a small screen |
| `profile.spec.ts` | Names and the coloured initials on cards |
| `tasks.spec.ts` | My tasks |
| `workspaces.spec.ts` | Invites, members, several workspaces |
| `security.spec.ts` | Database access rules, tested directly against the API |
| `offline.spec.ts` | Read-only boards without a connection, and removing the saved copies |
| `pwa.spec.ts` | Manifest and icons, dark mode |

The offline page needs a production build, so `offline.spec.ts` fails against `pnpm dev`.

The tests run in Chromium, the engine of Chrome, and in WebKit, the engine of Safari, each at
desktop and phone size. To run one of the four, add `--project` with `desktop`, `phone`,
`safari` or `iphone`. On Linux, WebKit also needs system libraries:
`pnpm exec playwright install-deps webkit`.

WebKit here is not a real iPhone. Its touches are simulated, so scrolling by finger, the
on-screen keyboard and the app on the home screen still need a try on a real one.

### Fuzz tests

`pnpm test:fuzz` uses boards at random, to find what the tests above do not think of. It adds,
drags, edits, deletes, undoes and searches, while answers and live updates arrive late and out of
step. It plays three games:

- `alone`: one person. The board must end up as that person left it, and nothing may jump back
  and forth on the way.
- `together`: two people at once. Both must end up seeing what is saved.
- `failing`: some saves fail and the connection drops. The page must go back to what is saved.

It is not part of CI, because it is slow and a new find would block an unrelated change. Run it
after changing `useBoard`, dragging or the card dialog. A failure prints the seed and every step:

```bash
FUZZ_RUNS=30 pnpm test:fuzz --project desktop            # more boards per game (normally 5)
FUZZ_SEED=516 FUZZ_RUNS=1 pnpm test:fuzz -g alone        # the choices of one failure again
```

`FUZZ_STEPS` sets the steps per person (normally 25). The projects are `desktop`, `phone` (dragging
by finger) and `safari`. Timing still varies, so a failure may need a few tries to come back. Once
understood, give it a test of its own in `tests/e2e/`.

## Deploy

CI (`.github/workflows/ci.yml`) runs every check on each pull request. Vercel's GitHub
integration deploys separately: a preview for each pull request, and production for each
push to `main`. It does not wait for the checks, so merge only when they pass.

### Supabase

1. Create a project, then apply the schema: `pnpm supabase link`, then `pnpm supabase db push`.
   The schema was rewritten as one file, so an older FamilyBoard database has to be emptied first.
2. Under Authentication > URL Configuration, set the site URL, and add
   `https://<your-domain>/auth/callback` to the redirect URLs.
3. Under Authentication > Email templates, use `supabase/templates/login.html` for both
   "Magic Link" and "Confirm signup". Without the code in it, people cannot log in to the
   app on an iPhone's home screen, because the link opens in Safari instead.
4. **Keep "Confirm email" on.** Invites are claimed by email address. With it off, anyone
   could sign up with somebody else's address and claim their invites.

### Vercel

Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in the project's
environment variables. The app does not use the service role key, so remove it if it is there.
