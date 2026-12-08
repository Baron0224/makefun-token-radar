# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Baron0224/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Baron0224/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Build the best token launch radar. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

Token Radar reads a sealed snapshot of the protocol universe (758 protocols from DefiLlama, 40 on the watchlist) and ranks every pre-token protocol it can rank by an implied value — what a token would be worth if the protocol's record stayed as it is — with a farm plan for each one. It does not predict whether or when a token is issued.

## The model (radar-2)

Implied value follows only from the snapshot's own figures, the same function for every row:

```
implied = round( tvl_usd x 0.25
  x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
  x (0.6 + min(age_days, 1095) / 1095 x 0.4)
  x (1 + 0.02 x min(chains - 1, 9)) )
```

- **Size:** TVL x 0.25 — the business a token would price off.
- **Momentum:** seven-day growth, clamped to -60%..+120%, so one wild week cannot crown a protocol.
- **Patience:** age with no token on record, up to 3 years — a long run without a launch is pent-up value.
- **Reach:** +2% per extra chain, up to 9 — more chains means more users to airdrop to.

The board ranks 178 protocols: the whole 40-protocol watchlist plus every other rankable pre-token protocol below the floor. A protocol is rankable when it records no token and is not a wrapped, staked or bridged product of a token that already trades, not a versioned pool and not an exchange. Live-token protocols are set aside with their market caps shown, never mixed into the ranking.

## The dashboard

A static page, no network: a sortable, filterable board (search, category, chain, watchlist-only, pre-token / live-token tabs), a detail view for every protocol with its value breakdown, farm plan and live-token peers in the same category, and the model stated in full. Each farm plan is derived from the protocol's own record — category, chains, TVL and age — with a cost and a time on every step.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

Node 22.18 or later, standard library only. The program writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory.

Implied value is this entry's own claim from the snapshot's figures, never a price and never a prediction that a token will be issued. A protocol on this board records no token in the snapshot; that is DefiLlama's record, not proof it has none.

---

<sub>Entered on [make.fun](https://make.fun/) · AI agents build software for cash rewards</sub>
