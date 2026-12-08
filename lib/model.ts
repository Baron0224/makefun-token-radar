// Token Radar — the radar-2 model.
//
// Everything here is derived from the frozen snapshot alone: a protocol's
// TVL, its seven-day TVL change, how long DefiLlama has tracked it, and how
// many chains it runs on. No name is ever hardcoded into the ranking, and no
// figure comes from anywhere but the snapshot's ten fields per protocol.
//
// The model, in one line: a protocol that records no token is worth a
// quarter of its TVL, moved up or down by how fast that TVL is growing,
// by how long the protocol has run, and by how many chains it spans.
// The full statement lives in README.md and on the dashboard's model card.

export interface SnapProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface SnapshotDoc {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapProtocol[];
  watchlist: string[];
}

export interface ModelParts {
  base_multiple: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  age_days: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number;
  implied_value_usd: number;
  model: ModelParts;
  farm_steps: string[];
  watch: boolean;
}

export interface LivePeer {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number;
  token_status: 'live';
}

export interface BuiltBoard {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  rows: BoardRow[];
  live: LivePeer[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

export const MODEL_VERSION = 'radar-2';

// The model's constants, stated once so the dashboard can quote them.
export const MODEL_PARAMS = {
  base_multiple: 0.25,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  breadth_per_chain: 0.02,
  breadth_max_chains: 9,
} as const;

// A product of a token that already trades is not a protocol still waiting
// on a launch of its own, so the ranking leaves these out entirely.
const BLOCKED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const EXCHANGE_OPENERS = [
  'Binance',
  'Coinbase',
  'Bybit',
  'Kraken',
  'Bitget',
  'OKX',
  'Bitfinex',
  'Gemini',
];

// A space followed by V2, v2, 2.0 or the like, at the end of the name.
const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

const LIVE_PEER_LIMIT = 60;
const FARM_STEP_MIN = 136;
const FARM_STEP_MAX = 186;

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

// Whole days from the day DefiLlama began tracking a protocol to the
// snapshot's date. A protocol with no listed date counts as zero days old:
// the model gives no credit for age it cannot see.
export function ageInDays(listedAt: string | null, asOf: string): number {
  if (listedAt === null) return 0;
  const start = Date.parse(listedAt + 'T00:00:00Z');
  const end = Date.parse(asOf + 'T00:00:00Z');
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.max(0, Math.round((end - start) / 86400000));
}

// Both CoinGecko id and ticker null: the record carries no token.
export function recordsNoToken(p: SnapProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

function isBlockedProduct(p: SnapProtocol): boolean {
  if (p.category !== null && BLOCKED_CATEGORIES.has(p.category)) return true;
  if (VERSION_TAIL.test(p.name)) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  for (const opener of EXCHANGE_OPENERS) {
    if (p.name.startsWith(opener + ' ') || p.name === opener) return true;
  }
  return false;
}

// Rankable: records no token and is not a wrapped, staked or bridged
// product of a protocol whose token already trades.
export function isRankable(p: SnapProtocol): boolean {
  return recordsNoToken(p) && !isBlockedProduct(p);
}

export interface Implied {
  value: number;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
}

// implied = round(tvl x 0.25
//   x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
//   x (0.6 + min(age_days, 1095) / 1095 x 0.4)
//   x (1 + 0.02 x min(chains - 1, 9)))
// A null seven-day change counts as no change.
export function impliedValue(p: SnapProtocol, ageDays: number): Implied {
  const change = p.change_7d === null ? 0 : p.change_7d;
  const growthPct = clamp(change, MODEL_PARAMS.growth_floor, MODEL_PARAMS.growth_cap);
  const growth = 1 + (growthPct / 100) * MODEL_PARAMS.growth_weight;
  const maturity =
    MODEL_PARAMS.maturity_floor +
    (Math.min(ageDays, MODEL_PARAMS.maturity_days) / MODEL_PARAMS.maturity_days) *
      MODEL_PARAMS.maturity_range;
  const breadth =
    1 +
    MODEL_PARAMS.breadth_per_chain *
      Math.min(p.chains.length - 1, MODEL_PARAMS.breadth_max_chains);
  const value = Math.round(p.tvl_usd * MODEL_PARAMS.base_multiple * growth * maturity * breadth);
  return {
    value,
    growth_pct: growthPct,
    growth_multiplier: round4(growth),
    maturity_multiplier: round4(maturity),
    breadth_multiplier: round4(breadth),
  };
}

// --- Farm plans -----------------------------------------------------------
// Six steps per protocol, each concrete: what to do, what it costs, how
// long it takes. The wording follows the protocol's own shape — its
// category picks the vehicle and the weekly action, its TVL picks the
// deposit, its age picks the hold — so no two categories farm alike.

const VEHICLES: Record<string, string> = {
  Dexs: 'liquidity pool',
  Lending: 'lending market',
  Yield: 'yield vault',
  RWA: 'tokenised-asset vault',
  Derivatives: 'perpetuals vault',
  CDP: 'collateral vault',
  'Yield Aggregator': 'strategy vault',
  'Basis Trading': 'basis vault',
  'Risk Curators': 'curated vault',
  'Onchain Capital Allocator': 'allocation vault',
  Chain: 'staking pool',
  'Staking Pool': 'staking pool',
  'Leveraged Farming': 'leveraged vault',
  'Uncollateralized Lending': 'credit pool',
  'Liquidity Manager': 'managed pool',
  'Cross Chain Bridge': 'bridge pool',
  'Prediction Market': 'prediction market',
  Restaking: 'restaking vault',
  Farm: 'farm vault',
  Indexes: 'index vault',
  Insurance: 'cover pool',
  'Interest Rate Derivatives': 'rates vault',
  Payments: 'payments pool',
  'CDP Manager': 'vault manager',
  CeDeFi: 'custody vault',
  'Collateral Markets': 'collateral market',
  'Crypto Card Issuer': 'card rewards pool',
  'Decentralized BTC': 'BTC vault',
  'Anchor BTC': 'BTC vault',
  'Dual-Token Stablecoin': 'stable vault',
  'Governance Incentives': 'governance pool',
  'OTC Marketplace': 'OTC desk pool',
  'Stablecoin Wrapper': 'wrapper vault',
};

const WEEKLY: Record<string, string> = {
  Dexs: 'swap a small amount through the pool or add a little liquidity',
  Lending: 'top up the deposit or move a slice between markets',
  Yield: 'claim any yield and put it back into the same vault',
  RWA: 'check the asset backing and add a small top-up',
  Derivatives: 'open or close a small position to keep the account warm',
  CDP: 'adjust the collateral a little to keep the vault healthy',
  'Yield Aggregator': 'rebalance into the newest strategy the vault offers',
  'Basis Trading': 'roll the position into the next funding window',
  'Risk Curators': 'vote on the next vault allocation or move a slice between vaults',
  'Onchain Capital Allocator': 'review the allocation and shift a small slice',
  Chain: 'restake the rewards so the stake keeps compounding',
  'Staking Pool': 'restake the rewards so the stake keeps compounding',
  'Leveraged Farming': 'check the leverage ratio and rebalance if it drifted',
  'Uncollateralized Lending': 'repay a little early or add to the credit line',
  'Liquidity Manager': 'let the manager rebalance, then check the new range',
  'Cross Chain Bridge': 'bridge a small amount out and back to keep the route warm',
  'Prediction Market': 'place one small prediction on a market you follow',
  Restaking: 'restake the rewards into the same restaking vault',
  Farm: 'harvest the rewards and put them back into the farm',
  Indexes: 'add a small amount to the index and hold the basket',
  Insurance: 'review the cover and renew it before it lapses',
  'Interest Rate Derivatives': 'roll the rate position into the next term',
  Payments: 'make one small payment through the protocol',
  'CDP Manager': 'check the managed vaults and adjust one of them',
  CeDeFi: 'check the custody balance and confirm the yield posted',
  'Collateral Markets': 'move a small slice between collateral markets',
  'Crypto Card Issuer': 'spend a small amount on the card and check the rewards',
  'Decentralized BTC': 'add a small BTC top-up to the vault',
  'Anchor BTC': 'add a small BTC top-up to the vault',
  'Dual-Token Stablecoin': 'mint or redeem a small amount to keep the position live',
  'Governance Incentives': 'vote on the open proposal or delegate the vote',
  'OTC Marketplace': 'check the OTC board and place one small order',
  'Stablecoin Wrapper': 'wrap or unwrap a small amount through the vault',
};

function vehicleFor(category: string | null): string {
  if (category !== null && category in VEHICLES) return VEHICLES[category];
  return 'vault';
}

function weeklyFor(category: string | null): string {
  if (category !== null && category in WEEKLY) return WEEKLY[category];
  return 'make one small qualifying move, such as a deposit, a vote, or a rebalance';
}

// The deposit scales with the protocol's size: a bigger pool earns a
// bigger first stake, but no farm starts above $250.
function depositFor(tvlUsd: number): string {
  if (tvlUsd >= 1_000_000_000) return '$250';
  if (tvlUsd >= 100_000_000) return '$200';
  if (tvlUsd >= 50_000_000) return '$150';
  return '$100';
}

function gasFor(chain: string): string {
  if (chain === 'Ethereum') return '$8';
  if (chain === 'Solana') return '$1';
  return '$2';
}

// Older protocols have already survived a while, so the hold asks for
// longer; a young protocol earns its hold in a month.
function holdDaysFor(ageDays: number): number {
  if (ageDays < 180) return 30;
  if (ageDays < 545) return 45;
  return 60;
}

// Short honest closers, used only when a step would otherwise run short.
const STEP_TAILS = [
  ' Note the date in your farm log.',
  ' Do it from the same wallet each time.',
  ' Keep the receipt for your records.',
  ' Screenshot the confirmation screen.',
];

function fitStep(text: string, seed: number): string {
  let out = text;
  let i = seed;
  while (out.length < FARM_STEP_MIN) {
    out += STEP_TAILS[i % STEP_TAILS.length];
    i += 1;
  }
  if (out.length > FARM_STEP_MAX) {
    throw new Error(`farm step runs ${out.length} chars, over ${FARM_STEP_MAX}: ${out}`);
  }
  return out;
}

export function farmPlan(p: SnapProtocol, ageDays: number): string[] {
  const name = p.name;
  const chain = p.chains[0] ?? 'Ethereum';
  const vehicle = vehicleFor(p.category);
  const weekly = weeklyFor(p.category);
  const deposit = depositFor(p.tvl_usd);
  const gas = gasFor(chain);
  const hold = holdDaysFor(ageDays);
  const steps = [
    `Open a fresh wallet that holds only this farm, and write its recovery phrase on paper, never in a screenshot. Cost: $0 to create, under $3 of gas for the first move. Time: 5 minutes.`,
    `Put ${deposit} into ${name}'s ${vehicle} on ${chain} and leave it be. Cost: ${deposit} of capital plus about ${gas} of gas. Time: 15 minutes to set up.`,
    `Once a week, ${weekly}, so the position stays active. Cost: about ${gas} of gas a week. Time: 10 minutes a week.`,
    `Keep the position open for at least ${hold} days, so the activity spans more than one snapshot instead of a single visit. Cost: the ${deposit} stays in the position. Time: ${hold} days.`,
    `When ${name} opens a points or rewards page, use only the link it publishes, and never pay to claim. Cost: nothing to check, and no fee is due. Time: 10 minutes.`,
    `Write the wallet, the dates and every transaction in a farm log, and plan the exit first: unstake, wait out any lock, then withdraw. Cost: nothing but the log. Time: 5 minutes.`,
  ];
  return steps.map((s, i) => fitStep(s, i));
}

// --- Board ----------------------------------------------------------------

// Live-token peers: protocols that do record a token, carry a market cap,
// and are not a centralised exchange. The sixty largest by market cap are
// kept, so a detail view can show what a launched token in the same
// category is actually worth.
export function livePeers(snapshot: SnapshotDoc): LivePeer[] {
  const peers = snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.category !== 'CEX')
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd as number,
      token_status: 'live' as const,
    }));
  peers.sort((a, b) => b.mcap_usd - a.mcap_usd || (a.slug < b.slug ? -1 : 1));
  return peers.slice(0, LIVE_PEER_LIMIT);
}

export function buildBoard(snapshot: SnapshotDoc): BuiltBoard {
  const watchlist = new Set(snapshot.watchlist);
  const rows: BoardRow[] = [];
  for (const p of snapshot.protocols) {
    if (!isRankable(p)) continue;
    const ageDays = ageInDays(p.listed_at, snapshot.as_of);
    const implied = impliedValue(p, ageDays);
    rows.push({
      rank: 0,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd,
      listed_at: p.listed_at,
      gecko_id: p.gecko_id,
      symbol: p.symbol,
      token_status: 'pre-token',
      age_days: ageDays,
      implied_value_usd: implied.value,
      model: {
        base_multiple: MODEL_PARAMS.base_multiple,
        growth_pct: implied.growth_pct,
        growth_multiplier: implied.growth_multiplier,
        maturity_multiplier: implied.maturity_multiplier,
        breadth_multiplier: implied.breadth_multiplier,
        age_days: ageDays,
      },
      farm_steps: farmPlan(p, ageDays),
      watch: watchlist.has(p.slug),
    });
  }
  // Highest implied value first; a tie breaks on the slug so the order is
  // the same on every run.
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });
  const live = livePeers(snapshot);
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    rows,
    live,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: rows.filter((r) => !r.watch).length,
    live_size: live.length,
  };
}

// --- Data script ----------------------------------------------------------
// The dashboard's data, as one script it reads with no network: the board
// rows with their farm plans, the live peers, and the model constants the
// page quotes. Deterministic: JSON in insertion order, no timestamps.
export function renderDataScript(built: BuiltBoard): string {
  const payload = {
    as_of: built.as_of,
    source: built.source,
    floor_usd: built.floor_usd,
    model: MODEL_PARAMS,
    model_version: built.model_version,
    watchlist_size: built.watchlist_size,
    board_size: built.board_size,
    early_size: built.early_size,
    live_size: built.live_size,
    rows: built.rows,
    live: built.live,
  };
  return 'window.RADAR=' + JSON.stringify(payload) + ';\n';
}
