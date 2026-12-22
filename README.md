# BotArena — a replayable duel arena for autonomous bots

[![make.fun](https://img.shields.io/badge/make.fun-u--freigeist--build--botarena--a--replayable--duel--arena--99ce2e6b-blue)](https://make.fun/competitions/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete, static browser app where two autonomous bot strategies
compete in sealed-bid delivery duels. Watch a duel live, replay a loss order by
order from its seed, run a round-robin leaderboard of all built-in bots, and
compare two versions of your own bot on identical opponents and seeds.

No network requests, no external fonts or scripts, no build step, no sign-in,
no real money — the app is plain files under `game/` and runs offline.

## How to open

Serve the `game/` folder with any static HTTP server (ES modules do not load
from a `file://` double-click in Chrome), for example from this repository:

```sh
node serve.ts          # then open http://localhost:8080
```

Node 22 or newer, standard library only; nothing to install.

## The duel rules (exactly as briefed)

- A duel has exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and pays at most a **price ceiling of 8–28 points**.
- Each bot starts each playing with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their own
  remaining capacity. Each submits one **hidden integer bid**, or passes.
- A bid is valid only if it is **above the bot's cost (3 points per capacity
  unit)**, **not above the ceiling**, and the bot has **enough capacity** left.
- The **lowest valid bid wins**. On equal bids a fixed seat priority decides:
  **Seat 1 wins ties** (shown on every bot card in the UI).
- The winner spends the capacity and earns **its bid minus its cost**.
- An order with no valid bid goes to nobody.
- The same 30 orders are **played twice with the seats swapped** (capacity
  resets to 24), so the tie priority favours each bot in one playing. The
  higher total score wins the duel; equal totals are a draw.

## Screens

1. **Arena / live duel** — choose Bot A, Bot B and a seed; play, pause, step
   forward/back through all 60 orders (both playings). Both bids, the winner,
   capacity left and running score are visible; the seed and duel-log hash are
   shown large.
2. **Replay** — open any finished duel from its seed (and bots) and step
   through every order with a per-order "why won/lost" explanation: lower bid,
   tie priority, pass, invalid-bid reason, or no valid bid. Seed and hash large.
3. **Leaderboard** — round-robin of all 7 built-in bots: each pair in both seat
   orders on 12 fixed seeds (504 duels), with wins/draws/losses, league points
   (3 per win, 1 per draw), average score, and a head-to-head matrix.
4. **Compare versions** — run bot version X and version Y (default: Taktik v1
   vs Taktik v2) against the same 3 opponents on the same 8 seeds; see the
   score and W-D-L difference plus the list of orders where the outcome changed.
5. **Developer** — the bot interface with a code sample, plus JSON export
   (download or copy) and import (file or paste) of a full duel log, with
   field-by-field validation and hash verification. A valid imported log opens
   in Replay.

## Built-in bots

All deterministic given the visible state and the seed:

| Bot | Strategy |
|---|---|
| Sprint v1 | Lowest legal bid (cost + 1) — wins volume, earns 1 per order |
| Marge v1 | Bids for margin — about 55% of the headroom above cost |
| Taktik v1 | Adapts margin to remaining capacity vs orders left |
| Taktik v2 | Value-density pricing, refuses poor orders while scarce, endgame spend-down |
| Dichte v1 | Density sniper — only rich headroom-per-unit orders, bid low |
| Geduld v1 | Patient — passes early, strikes late with fresh capacity |
| Zufall-fix v1 | Seeded pseudo-random margin — deterministic for a given seed |

## Bot interface

A bot is a plain object with a `bid(state)` function. It receives only the
visible state and returns an integer bid, or `null` to pass:

```js
export const myBot = {
  id: 'my-bot', name: 'MyBot', version: 'v1',
  tagline: 'What this strategy does, in one line.',
  bid(state) {
    const { order, capacityLeft, ordersLeft } = state;
    if (capacityLeft < order.size) return null;   // cannot afford it
    if (order.ceiling <= order.cost) return null; // no legal bid exists
    const margin = capacityLeft > ordersLeft ? 2 : 6;
    const bid = order.cost + margin;
    return bid <= order.ceiling ? bid : null;
  },
};
```

`state` fields: `order { size, ceiling, cost }`, `capacityLeft`,
`capacityStart`, `ordersLeft` (including this order), `orderIndex`, `seat`
(1 or 2 — Seat 1 wins ties), `leg` (1 or 2, seats swap), `score`, `seed`, and
`randomValue` — a seeded number in [0, 1) that is identical on every replay,
so even a "random" bot stays deterministic. Do not use `Math.random()`.

### Adding a bot

Copy any bot in `game/src/bots.js`, change its `id`/`name`/`tagline` and
`bid(state)`, and add it to the `BUILT_IN_BOTS` array. It immediately appears
in the Arena, Replay, Leaderboard and Compare screens — no other wiring.

## Determinism and the duel-log hash

Orders and per-decision random values come from a seeded integer RNG
(xmur3-style seed hashing + mulberry32) in `game/src/duel-engine.js`. The same
seed and the same two bots always produce exactly the same duel log. A short
8-hex-digit FNV-1a hash of the canonical log (seed, bots, orders, every bid,
winner, capacity and score) is shown large on the Arena and Replay screens, and
is re-verified when a log is imported — an edited log is rejected.

## Project layout

- `game/index.html` — page shell and tabs
- `game/src/duel-engine.js` — `createOrders`, `runDuel`, `validateBid`, `hashDuelLog`
- `game/src/bots.js` — bot interface documentation and the reference bots
- `game/src/league.js` — `runRoundRobinLeaderboard`, `compareBotVersions`
- `game/src/duel-log.js` — `exportDuelLogJson`, `parseImportedDuelLog`, `verifyDuelLogHash`
- `game/src/app.js` — the five screens, all driven by the real engine
- `game/src/styles.css` — arena theme
- `main.ts` — entry program: copies `game/` + `screenshots/` to `/output` and
  writes `dossier.json` via the vendored `vendor/makefun-game.ts`
- `serve.ts` — tiny local static server for `game/`
- `tests/engine.test.mjs` — engine tests: `node tests/engine.test.mjs`

## License

MIT — see [LICENSE](LICENSE).
