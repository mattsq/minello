import { addMember, createBoard, expect, test } from '../fixtures'
import { Model, Player, savedBoard } from './player'
import { Random } from './random'

// Each test uses a board at random. A failure prints the seed and everything that was done.
// The same seed makes the same choices, but answers may still arrive in another order.
const firstSeed = Number(process.env.FUZZ_SEED ?? Date.now() % 1_000_000)
const runs = Number(process.env.FUZZ_RUNS ?? 5)
const steps = Number(process.env.FUZZ_STEPS ?? 25)

// Only without a service worker can Playwright delay every request.
test.use({ serviceWorkers: 'block' })

const modes = {
  /** One person and no failures: the board must end up exactly as that person left it. */
  alone: { people: 1, failures: 0 },
  /** Two people at once: both must end up seeing what is saved. */
  together: { people: 2, failures: 0 },
  /** Some saves fail: the page must go back to what is saved. */
  failing: { people: 1, failures: 0.25 },
}

for (const [mode, { people, failures }] of Object.entries(modes)) {
  for (let seed = firstSeed; seed < firstSeed + runs; seed++) {
    test(`${mode}, seed ${seed}`, async ({ person, hasTouch }) => {
      test.setTimeout(60_000 + steps * 5000)
      const random = new Random(seed)
      const start = { l001: ['c001', 'c002', 'c003'], l002: ['c004', 'c005'], l003: [] }
      const owner = await person('owner')
      const board = await createBoard(owner, start)

      const done: string[] = []
      const log = (line: string) => done.push(line)
      let count = 5
      const newName = (kind: string) => `${kind}${String(++count).padStart(3, '0')}`
      const model = people === 1 && failures === 0 ? new Model(start) : null

      const players: Player[] = []
      const recent = { card: null }
      for (let i = 0; i < people; i++) {
        const somebody = i === 0 ? owner : await person('partner')
        if (i > 0) await addMember(board.workspaceId, somebody)
        const options = {
          random: new Random(random.below(1e9)),
          log,
          newName,
          model,
          recent,
          failures,
          isTouch: hasTouch,
        }
        players.push(await Player.open(['Ann', 'Ben'][i], somebody, board.path, options))
      }

      const problems = () => players.flatMap((player) => player.problems)
      const report = () => `Seed ${seed}. What happened:\n${done.join('\n')}`
      await Promise.all(
        players.map(async (player) => {
          for (let step = 0; step < steps && problems().length === 0; step++) await player.act()
        })
      )
      expect(problems(), report()).toEqual([])

      for (const player of players) await player.tidyUp()
      expect(problems(), report()).toEqual([])
      for (const player of players) {
        await expect
          .poll(async () => ({ shown: await player.shown(), saved: await savedBoard(board.id) }), {
            message: `${player.name} sees what is saved. ${report()}`,
          })
          .toEqual(await savedBoard(board.id).then((saved) => ({ shown: saved, saved })))
      }
      if (model) expect(await savedBoard(board.id), report()).toEqual(model.shown())
    })
  }
}
