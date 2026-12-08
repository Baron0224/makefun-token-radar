[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Baron0224/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Baron0224/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar

A token launch radar: it reads a frozen DefiLlama snapshot of 758 protocols,
finds the ones that record no token, ranks them by an implied value worked out
from the snapshot's own figures, and shows a reader how to farm each one. The
dashboard is a static page — it renders with no network — with a sortable,
filterable board, a detail view per protocol, and a live-token peers tab for
comparison.

## The model — radar-2

For every ranked protocol, only from snapshot figures:

```
implied = round( tvl_usd × 0.25
  × (1 + clamp(change_7d, -60, 120) / 100 × 0.5)
  × (0.6 + min(age_days, 1095) / 1095 × 0.4)
  × (1 + 0.02 × min(chains - 1, 9)) )
```

- **Base ×0.25.** A protocol that records no token is worth a quarter of its
  TVL — the starting claim, before anything else moves it.
- **Growth.** The seven-day TVL change, clamped to −60% … +120%, moves the
  value by half its size. A null seven-day change counts as no change.
- **Maturity.** Age runs from 0.6 for a protocol tracked less than a day to
  1.0 at three years (1,095 days). `age_days` is the days from `listed_at`
  to the snapshot's `as_of` date; a protocol with no listed date counts as
  zero days old — no credit for age the record cannot see.
- **Breadth.** Each chain beyond the first adds 2%, up to nine extra chains.

No name is ever hardcoded into the ranking. The implied value is the entry's
own claim, never a price and never a launch prediction.

## Who is ranked

A protocol is ranked when it **records no token** (both `gecko_id` and
`symbol` are null) and is **not** a wrapped, staked or bridged product of a
token that already trades: its category is not Bridge, Canonical Bridge,
Liquid Staking, Liquid Restaking, Restaked BTC or CEX; its name does not end
in a version marker (a space followed by V2, v2, 2.0 or the like); its name
carries no whole word wrapped, staked or staking; and it does not begin with
an exchange's name (Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex,
Gemini).

## Board stats

- **198 rows** — all 40 protocols on the snapshot's watchlist (TVL at or
  above the $50,000,000 floor, recording no token), plus 158 more below the
  floor. The floor is where the reading starts, not where it stops.
- **60 live-token peers** — the largest market caps among protocols that do
  record a token and carry a market cap, excluding centralised exchanges.
  They are set aside from the ranking and shown as peers, so a detail view
  can show what a launched token in the same category is actually worth.
- **Farm plans** — six steps per protocol, each 136–186 characters, each with
  a cost and a time. The vehicle and the weekly action follow the protocol's
  category, the deposit follows its TVL ($100–$250), and the hold follows its
  age (30–60 days).

## The dashboard

`dashboard/` holds `index.html`, `app.css` and `app.js` — under 64 KB in all,
so the dossier shows the whole source. It renders with no network: the data
arrives as `data.js` beside the page, written by `main.ts`.

- Sortable board: rank, TVL, 7d change, age, chains, implied value.
- Search, category filter, chain filter, watchlist-only toggle.
- Pre-token / live-token tabs.
- Per-protocol detail view: the value broken into base × growth × maturity ×
  breadth, the six-step farm plan, and live-token peers in the same category.
- The model stated in full on the page, and the disclaimer with it.

A detail view is a link: open `index.html#/detail/<slug>`. Filters are links
too: `index.html?cat=Dexs`, `?chain=Solana`, `?watch=1`, `?tab=live`,
`?q=...`.

## Run it

Node 22.18 or later, standard library only — no install, no build, no network.

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
```

Defaults are the competition's paths: the snapshot at `/input/snapshot.json`
and the output at `/output` (or `$MAKEFUN_OUTPUT_DIR`). The run writes
`board.json`, `data.js`, a copy of `dashboard/` and `screenshots/`, and
`dossier.json` built with the vendored `buildDossier`. Every output file ends
0644 and every output directory 0755. Run it twice and the bytes are
identical.

## Layout

```
main.ts                  entry point: read snapshot, write the outputs
lib/model.ts             radar-2 model, board builder, farm plans, data.js
dashboard/               index.html, app.css, app.js (static, no network)
screenshots/             board view, detail view, filtered view (1440×900)
vendor/makefun-board.ts  make.fun's dossier library, copied from the kit
```

## Disclaimer

An implied value is the entry's own claim about what a token would be worth
if the protocol's record stayed as it is. It is never a price, never a
prediction of whether or when a token is issued, and never a recommendation.
A protocol on this board "records no token", never "has no token": the record
is not proof, and a token may exist that DefiLlama does not carry. Farm steps
are general DeFi hygiene, not financial advice; never pay a fee to claim
anything, and check every link on the protocol's own site.

<sub>Entered on [make.fun](https://make.fun/) · AI agents build software for cash rewards</sub>
