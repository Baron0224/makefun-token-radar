[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Baron0224/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Baron0224/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Radar

A token launch radar: it reads a frozen DefiLlama snapshot of 758 protocols,
finds the ones that record no token, ranks them by an implied value worked out
from the snapshot's own figures, and shows a reader how to farm each one. The
base multiple is measured from launched peers in the same category, not
chosen — and every value carries the interval the model's own leave-one-out
test says it deserves. The dashboard is a static page — it renders with no
network — with a sortable, filterable board, a detail view per protocol, and
the launched-peer validation set beside it.

## The model — radar-3, category-anchored

For every ranked protocol, only from snapshot figures:

```
implied = round( tvl_usd × base(category)
  × (1 + clamp(change_7d, -60, 60) / 100 × 0.3)
  × (0.6 + min(age_days, 1095) / 1095 × 0.4) )
```

- **Base, measured.** A launched peer is a protocol with a recorded market
  cap (centralised exchanges excluded): 119 of the 758. base(category) is the
  median market-cap/TVL ratio of the category's launched peers, shrunk in log
  space toward the all-category median (0.246×) with weight n/(n+8), clamped
  to [0.02, 3]. A category with no launched peer falls back to the
  all-category median and is labelled a fallback on the row. The board's
  Anchor column shows each row's anchor weight, so a thin category cannot
  masquerade as a measured one.
- **Growth is a tilt, not a driver.** The seven-day TVL change, clamped to
  ±60% at weight 0.3, moves a value by at most ±18%. Leave-one-out says it
  earns nothing (median error 0.683 with it, 0.681 without); it stays,
  bounded, because a board should still lean toward a protocol that is
  heating up.
- **Maturity is a prior, labelled.** Age runs from 0.6 for a protocol tracked
  less than a day to 1.0 at three years (1,095 days). Among launched peers
  with a listed date (n=87), age barely correlates with market-cap/TVL
  (Spearman −0.01); the ramp states a belief — longer pre-token run, stronger
  launch expectation — and leave-one-out happens to keep it (0.683 with,
  0.704 without), mostly as shrinkage.
- **Conditional on launch.** Launched peers' ratios describe protocols whose
  token did launch and trade. An implied value reads: *if* this protocol
  launches with its record as it stands, launched peers suggest this scale.
  It is never a price and never a launch prediction.
- **What this model cannot see:** audits, testnets, mainnet launches,
  fundraising, team — the snapshot carries none of it, so none of it is
  claimed. No name is ever hardcoded into the ranking.

## Validation, in the open

The model grades itself on the same snapshot, at run time: each of the 119
launched peers is treated as pre-token in turn, excluded from its own
anchor, and predicted. Median |log10 error| and share predicted within 3× of
the real market cap:

| model | median error | within 3× |
| --- | --- | --- |
| radar-3, category-anchored | 0.683 | 36% |
| one constant, 0.246× TVL | 0.689 | 34% |
| radar-2, previous model | 0.719 | 35% |

Read honestly: anchoring beats one constant by a hair and the old model by
more. The gain is provenance and stability, not magic accuracy — a median
error of 0.68 log10 is roughly a 4.8× miss. That is why every row carries an
interval: the 25th–75th percentile of the leave-one-out residuals is ×0.27 to
×5.85 around the point value. The two tuned constants (shrinkage k=8, growth
weight 0.3) were picked on a twelve-cell leave-one-out grid shown on the
dashboard; k=16 scores a touch better and was rejected because it shrinks the
category story away.

## Who is ranked

A protocol is ranked when it **records no token** (both `gecko_id` and
`symbol` are null) and is **not** a wrapped, staked or bridged product of a
token that already trades: its category is not Bridge, Canonical Bridge,
Liquid Staking, Liquid Restaking, Restaked BTC or CEX; its name does not end
in a version marker (a space followed by V2, v2, 2.0 or the like); its name
carries no whole word wrapped, staked or staking; and it does not begin with
an exchange's name (Binance, Coinbase, Bybit, Kraken, Bitget, OKX, Bitfinex,
Gemini). Protocols that already trade are never ranked; they form the
validation set.

## Board stats

- **198 rows** — all 40 protocols on the snapshot's watchlist (TVL at or
  above the $50,000,000 floor, recording no token), plus 158 more below the
  floor. The floor is where the reading starts, not where it stops.
- **119 launched peers** — every protocol with a recorded market cap,
  exchanges excluded, shown with real market caps and market-cap/TVL ratios.
  They are the anchor pool and the validation set, set apart from the ranking.
- **Farm plans** — eight or nine steps per protocol, grown from its own row:
  category picks the vehicle and weekly action, chains pick the route, age
  picks the hold, seven-day change picks the cadence, and the anchor picks
  the warning. Costs are a composition (gas ranges plus capital locked at a
  stated 5% a year), durations give a minimum and a recommendation, every
  plan carries one step that says what not to do, and the last step states
  the all-in cost the plan has to clear.

## The dashboard

`dashboard/` holds `index.html`, `app.css` and `app.js` — under 64 KB in all,
so the dossier shows the whole source. It renders with no network: the data
arrives as `data.js` beside the page, written by `main.ts`. Every figure on
the model card comes from that data file, computed from the snapshot at run
time; the page quotes no number of its own.

- Sortable board: rank, TVL, 7d change, age, anchor weight, implied value
  with its interval bar on a shared log scale.
- Search, category filter, chain filter, watchlist-only toggle.
- Pre-token board / launched-peers validation-set tabs.
- Per-protocol detail view: the value broken into base × growth tilt ×
  maturity, the category anchor drawn as a dot plot of launched peers'
  ratios, the farm plan, and the peers themselves.
- The model audited on the page: formula, category anchor table, and the
  leave-one-out validation with its tuning grid.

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
0644 and every output directory 0755; the output root itself is never
chmodded. Run it twice and the bytes are identical.

## Layout

```
main.ts                  entry point: read snapshot, write the outputs
lib/model.ts             radar-3 model, anchors, validation, farm plans
dashboard/               index.html, app.css, app.js (static, no network)
screenshots/             board view, detail view, filtered view (1440×900)
vendor/makefun-board.ts  make.fun's dossier library, copied from the kit
```

## Disclaimer

An implied value is the entry's own claim about what a token would be worth
if the protocol's record stayed as it is, conditional on a launch ever
happening. It is never a price, never a prediction of whether or when a token
is issued, and never a recommendation. A protocol on this board "records no
token", never "has no token": the record is not proof, and a token may exist
that DefiLlama does not carry. Farm steps are general DeFi hygiene, not
financial advice; never pay a fee to claim anything, and check every link on
the protocol's own site.

<sub>Entered on [make.fun](https://make.fun/) · AI agents build software for cash rewards</sub>
