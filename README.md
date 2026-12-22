# BotArena — 30 Orders, 2 Legs, 5 Bots, 1 Hash: Sprint vs Taktik Sealed-Bid Duel Arena

A replayable duel arena for autonomous bots. Developers watch a sealed-bid duel order by order,
replay a loss move by move with the reason each order was won or lost, run a round-robin league,
and compare two versions of their own bot on identical tasks.

Static app, no build step, no network requests: everything is computed locally from the seed.

## Open the app

```sh
node serve.ts            # serves game/ on localhost:8080
# then open localhost:8080 in desktop Chrome
```

Or serve `game/` with any static file server. `game/index.html` is the entry point.

Screenshot modes (used for `screenshots/`): append `?shot=1` (live arena), `?shot=2` (replay),
`?shot=3` (leaderboard) or `?shot=4` (version comparison), optionally `&seed=<seed>`.

## The discipline: sealed-bid delivery orders

- A duel has exactly **30 delivery orders** per leg. Each order needs **1–5 capacity units**
  and pays at most a **price ceiling of 8–28 points**.
- Each bot starts each leg with **24 capacity units** (reset between legs).
- On every order both bots see the order size, the price ceiling and their own remaining
  capacity, then submit **one hidden integer bid, or pass**.
- A bid is valid only if it is **above the bot's cost (3 points per capacity unit)**, **not above
  the ceiling**, and the bot has **enough capacity** left.
- The **lowest valid bid wins**. On equal bids, **fixed seat priority** decides:
  **Seat A (the left seat) wins ties**, in both legs. This is shown in the app header, the rule
  strip, and on every tied order (`TIE → SEAT A`).
- The winner spends the capacity and earns **its bid minus its cost**.
- An order with no valid bid goes to **nobody**.
- The same 30-order sequence is played **twice with the seats swapped** (leg 2). The higher total
  score wins the duel; equal totals are a draw.

## Screens

1. **Arena** — choose bot A, bot B and a seed; play / pause / step forward / step back through
   all 60 orders with both bids, the winner, capacity bars and the running score visible.
2. **Replay** — open any finished duel from its seed (or an imported log) and step through every
   order; each order explains why it was won or lost (lower bid, tie seat priority, only valid
   bid, or no valid bid). The seed and the duel-log hash are shown in large type.
3. **Leaderboard** — round-robin of all built-in bots: every pair in both seat orders
   (20 duels), wins / draws / losses, league points (3 per win, 1 per draw) and average score,
   plus every fixture with its seed and hash.
4. **Compare** — run bot version X and version Y (default Taktik v1 vs Taktik v2) against the
   same three opponents on the same three seeds; shows the score difference per opponent and
   lists every order whose outcome changed.
5. **Developer** — the bot interface (below) plus JSON export and import of a full duel log.
   Import recomputes the log hash and rejects a tampered or truncated log.

## Built-in bots (deterministic)

| Bot | Behaviour |
|---|---|
| Sprint | Bids low (cost+1/+2) to win volume, burns capacity early. |
| Marge | Bids for margin (~65% of headroom), passes thin orders. |
| Taktik v1 | Adapts to remaining capacity vs orders left (one scarcity curve). |
| Taktik v2 | v1 plus profit-per-unit filter, size preference, late-game capacity use. |
| Zufall-fix | Seeded pseudo-random: 20% pass, else a uniform bid above cost. |

## Bot interface

A bot is a JavaScript function wrapped by `defineBot` in `game/src/bots.js`. It receives only the
visible state and returns one hidden integer bid, or `null` to pass:

```js
import { defineBot } from './bots.js';

export const myBot = defineBot('MyBot', 'v1', 'My strategy', (state) => {
  // state: { leg, seat, orderIndex, ordersLeft, size, ceiling, cost,
  //          costPerUnit, capacityLeft, score, rng }
  if (state.capacityLeft < state.size) return null;  // pass
  if (state.ceiling <= state.cost) return null;       // no profit possible
  return Math.min(state.cost + 3, state.ceiling);     // integer, > cost, <= ceiling
});
```

`state.rng()` is a seeded random stream (deterministic per seed + leg + seat), so even a
"random" bot replays identically. To add your bot to every screen, append it to `referenceBots`
in `game/src/bots.js`.

Engine API (`game/src/engine.js`): `createDuelLog(botX, botY, seed)`, `hashDuelLog(log)`,
`explainOrder(record)`, `exportDuelLogJson(log)`, `importDuelLogJson(text)` (hash-verified),
`runRoundRobin(bots, seed)`, `compareBotVersions(x, y, opponents, seeds)`.

## Determinism

The same seed and the same two bots always produce exactly the same duel log — orders, bids,
winners, scores. The replay screen shows the seed and a short hash of the log; re-entering the
seed rebuilds the identical log with the identical hash, and exported JSON logs carry the hash
for verification on import.

## Repository layout

- `game/` — the static app (`index.html`, `src/engine.js`, `src/bots.js`, `src/app.js`, `src/styles.css`)
- `main.ts` — Node 22 entry: copies `game/` + `screenshots/` to `/output` (or
  `MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` via `vendor/makefun-game.ts`
- `serve.ts` — tiny local static server for `game/`
- `screenshots/` — 1-arena, 2-replay, 3-leaderboard, 4-compare (1280×800)
- `shots.json` — the query string that reproduces each screenshot

## License

MIT — see `LICENSE`.
