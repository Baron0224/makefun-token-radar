// Token Radar — the radar-3 model: category-anchored implied values.
//
// Everything here is derived from the frozen snapshot alone. The base
// multiple is not chosen: it is measured from the snapshot's own launched
// protocols. A launched peer is a protocol with a recorded market cap
// (centralised exchanges excluded); each category's base is the median
// market-cap-to-TVL ratio of its launched peers, shrunk toward the
// all-category median by how many peers the category has. A category with
// no launched peer falls back to the all-category median, and the board
// says so on the row.
//
//   implied = round( tvl_usd x base(category)
//     x (1 + clamp(change_7d, -60, 60) / 100 x 0.3)
//     x (0.6 + min(age_days, 1095) / 1095 x 0.4) )
//
// The model also grades itself, in the open, on the same snapshot:
// leave-one-out over the launched peers (pretend each is pre-token,
// predict its market cap, compare with the real one), against a constant
// multiple and against the previous radar-2 formula. The spread of those
// residuals is the interval shown beside every implied value. The full
// statement, with the numbers, lives on the dashboard's model card.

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

export interface Anchor {
  category: string | null;
  n: number; // launched peers behind this anchor
  median_ratio: number | null; // their median mcap/TVL, before shrinkage
  base: number; // the multiple the model uses, after shrinkage + clamp
  weight: number; // n / (n + k): how much of base is category, not global
  fallback: boolean; // no launched peer: base is the all-category median
  clamped: boolean; // shrinkage landed outside [0.02, 3] and was clamped
  board_rows: number; // ranked rows in this category
}

export interface ModelParts {
  base_multiple: number;
  anchor_n: number;
  anchor_weight: number;
  anchor_median: number | null;
  anchor_fallback: boolean;
  growth_pct: number;
  growth_multiplier: number;
  maturity_multiplier: number;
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
  listed_at: string | null;
  token_status: 'pre-token';
  age_days: number;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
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
  ratio: number; // mcap / TVL: what the anchor medians are taken over
  age_days: number;
  token_status: 'live';
}

export interface Validation {
  live_count: number;
  global_median: number;
  vb_median_err: number;
  vb_within_3x: number;
  constant_median_err: number;
  constant_within_3x: number;
  v2_median_err: number;
  v2_within_3x: number;
  no_growth_median_err: number;
  no_maturity_median_err: number;
  grid_ks: number[];
  grid_gws: number[];
  grid_median_err: number[][]; // [k][gw]
  residual_q25_mult: number;
  residual_median_mult: number;
  residual_q75_mult: number;
  maturity_spearman: number;
  maturity_n: number;
}

export interface BuiltBoard {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  rows: BoardRow[];
  live: LivePeer[];
  anchors: Anchor[];
  validation: Validation;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

export const MODEL_VERSION = 'radar-3';

// The model's constants, stated once so the dashboard can quote them.
// shrink_k and growth_weight were picked on the leave-one-out grid the
// validation below recomputes; the rest are stated priors, labelled as
// such on the model card.
export const MODEL_PARAMS = {
  shrink_k: 8,
  growth_weight: 0.3,
  growth_clamp: 60,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  base_min: 0.02,
  base_max: 3,
  opportunity_rate: 0.05, // farm-plan capital cost, per year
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

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Linear-interpolation quantile, the textbook definition.
function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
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

// Launched peers: a recorded market cap on a recorded TVL, exchanges out.
// These are the validation set and the anchor pool; they are never ranked.
export function isLaunchedPeer(p: SnapProtocol): boolean {
  return (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0 && p.category !== 'CEX';
}

// --- Anchors --------------------------------------------------------------

interface AnchorSet {
  globalMedian: number;
  byCategory: Map<string | null, Anchor>;
}

function buildAnchors(peers: SnapProtocol[], shrinkK: number): AnchorSet {
  const ratios = peers.map((p) => (p.mcap_usd as number) / p.tvl_usd);
  const globalMedian = median(ratios);
  const grouped = new Map<string | null, number[]>();
  peers.forEach((p, i) => {
    const list = grouped.get(p.category) ?? [];
    list.push(ratios[i]);
    grouped.set(p.category, list);
  });
  const byCategory = new Map<string | null, Anchor>();
  for (const [category, list] of grouped) {
    const med = median(list);
    const weight = list.length / (list.length + shrinkK);
    // Shrink in log space: a thin category's median is pulled toward the
    // all-category median by the share of evidence it does not have.
    const shrunk = Math.exp(weight * Math.log(med) + (1 - weight) * Math.log(globalMedian));
    const base = clamp(shrunk, MODEL_PARAMS.base_min, MODEL_PARAMS.base_max);
    byCategory.set(category, {
      category,
      n: list.length,
      median_ratio: round4(med),
      base: round4(base),
      weight: round4(weight),
      fallback: false,
      clamped: base !== shrunk,
      board_rows: 0,
    });
  }
  return { globalMedian, byCategory };
}

function anchorFor(set: AnchorSet, category: string | null): Anchor {
  const found = set.byCategory.get(category);
  if (found) return found;
  // No launched peer in this category records a market cap. The base is
  // the all-category median and the row is labelled a fallback.
  return {
    category,
    n: 0,
    median_ratio: null,
    base: round4(clamp(set.globalMedian, MODEL_PARAMS.base_min, MODEL_PARAMS.base_max)),
    weight: 0,
    fallback: true,
    clamped: false,
    board_rows: 0,
  };
}

// --- The value model --------------------------------------------------------

function growthMultiplier(change7d: number | null, weight: number): number {
  const change = change7d === null ? 0 : change7d;
  const pct = clamp(change, -MODEL_PARAMS.growth_clamp, MODEL_PARAMS.growth_clamp);
  return 1 + (pct / 100) * weight;
}

function maturityMultiplier(ageDays: number): number {
  return (
    MODEL_PARAMS.maturity_floor +
    (Math.min(ageDays, MODEL_PARAMS.maturity_days) / MODEL_PARAMS.maturity_days) *
      MODEL_PARAMS.maturity_range
  );
}

interface PredictOptions {
  shrinkK: number;
  growthWeight: number;
  useMaturity: boolean;
  excludeSlug?: string;
}

// Predict a protocol's market cap as if it recorded no token. Used for the
// board (pre-token rows) and for leave-one-out (launched peers, each
// excluded from its own anchor).
function predict(
  p: SnapProtocol,
  ageDays: number,
  peers: SnapProtocol[],
  fullSet: AnchorSet,
  opts: PredictOptions,
): number {
  const set =
    opts.excludeSlug === undefined && opts.shrinkK === MODEL_PARAMS.shrink_k
      ? fullSet
      : buildAnchors(
          peers.filter((q) => q.slug !== opts.excludeSlug),
          opts.shrinkK,
        );
  const base = anchorFor(set, p.category).base;
  const growth = growthMultiplier(p.change_7d, opts.growthWeight);
  const maturity = opts.useMaturity ? maturityMultiplier(ageDays) : 1;
  return p.tvl_usd * base * growth * maturity;
}

// The previous model, radar-2, kept only so the validation can grade
// against it in the open: 0.25 x TVL, growth at half weight clamped to
// -60..+120, maturity, +2% per extra chain.
function predictV2(p: SnapProtocol, ageDays: number): number {
  const change = p.change_7d === null ? 0 : p.change_7d;
  const growth = 1 + (clamp(change, -60, 120) / 100) * 0.5;
  const breadth = 1 + 0.02 * Math.min(p.chains.length - 1, 9);
  return p.tvl_usd * 0.25 * growth * maturityMultiplier(ageDays) * breadth;
}

function looStats(
  peers: SnapProtocol[],
  ages: Map<string, number>,
  predictOne: (p: SnapProtocol) => number,
): { medianErr: number; within3x: number; residuals: number[] } {
  const errors: number[] = [];
  const residuals: number[] = [];
  for (const p of peers) {
    const pred = predictOne(p);
    const residual = Math.log10((p.mcap_usd as number) / pred);
    residuals.push(residual);
    errors.push(Math.abs(residual));
  }
  return {
    medianErr: median(errors),
    within3x: errors.filter((e) => e <= Math.log10(3)).length / errors.length,
    residuals,
  };
}

function spearman(xs: number[], ys: number[]): number {
  const rank = (values: number[]): number[] => {
    const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    const ranks = new Array<number>(values.length);
    order.forEach(([, idx], r) => {
      ranks[idx] = r;
    });
    return ranks;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  const n = xs.length;
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i += 1) {
    cov += (rx[i] - mx) * (ry[i] - my);
    vx += (rx[i] - mx) ** 2;
    vy += (ry[i] - my) ** 2;
  }
  return cov / Math.sqrt(vx * vy);
}

function validate(
  peers: SnapProtocol[],
  ages: Map<string, number>,
  fullSet: AnchorSet,
): Validation {
  const vb = (opts: Partial<PredictOptions>) => (p: SnapProtocol) =>
    predict(p, ages.get(p.slug) ?? 0, peers, fullSet, {
      shrinkK: MODEL_PARAMS.shrink_k,
      growthWeight: MODEL_PARAMS.growth_weight,
      useMaturity: true,
      excludeSlug: p.slug,
      ...opts,
    });
  const main = looStats(peers, ages, vb({}));
  const constant = looStats(peers, ages, (p) => p.tvl_usd * fullSet.globalMedian);
  const v2 = looStats(peers, ages, (p) => predictV2(p, ages.get(p.slug) ?? 0));
  const noGrowth = looStats(peers, ages, vb({ growthWeight: 0 }));
  const noMaturity = looStats(peers, ages, vb({ useMaturity: false }));
  const gridKs = [2, 4, 8, 16];
  const gridGws = [0, 0.3, 0.5];
  const grid = gridKs.map((k) =>
    gridGws.map(
      (gw) => round4(looStats(peers, ages, vb({ shrinkK: k, growthWeight: gw })).medianErr),
    ),
  );
  // Does age predict the ratio among launched peers? Only peers with a
  // listed date can answer; the model card reports whatever this says.
  const dated = peers.filter((p) => p.listed_at !== null);
  const rho = spearman(
    dated.map((p) => ages.get(p.slug) ?? 0),
    dated.map((p) => Math.log10((p.mcap_usd as number) / p.tvl_usd)),
  );
  return {
    live_count: peers.length,
    global_median: round4(fullSet.globalMedian),
    vb_median_err: round4(main.medianErr),
    vb_within_3x: round4(main.within3x),
    constant_median_err: round4(constant.medianErr),
    constant_within_3x: round4(constant.within3x),
    v2_median_err: round4(v2.medianErr),
    v2_within_3x: round4(v2.within3x),
    no_growth_median_err: round4(noGrowth.medianErr),
    no_maturity_median_err: round4(noMaturity.medianErr),
    grid_ks: gridKs,
    grid_gws: gridGws,
    grid_median_err: grid,
    residual_q25_mult: round4(10 ** quantile(main.residuals, 0.25)),
    residual_median_mult: round4(10 ** quantile(main.residuals, 0.5)),
    residual_q75_mult: round4(10 ** quantile(main.residuals, 0.75)),
    maturity_spearman: round4(rho),
    maturity_n: dated.length,
  };
}

// --- Farm plans -----------------------------------------------------------
// Each plan is grown from the protocol's own snapshot row: its category
// picks the vehicle and the weekly action, its chains pick the route, its
// age picks the hold, its seven-day change picks the cadence, and its
// anchor picks the warning. Costs are stated as a composition (gas +
// capital locked at a stated opportunity rate), as ranges, with the
// break-even the plan has to clear. Every plan carries one step that says
// what not to do, chosen by the row's weakest signal.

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
function depositFor(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 250;
  if (tvlUsd >= 100_000_000) return 200;
  if (tvlUsd >= 50_000_000) return 150;
  return 100;
}

// Gas per transaction as a range, by the chain the move happens on.
function gasRange(chain: string): [number, number] {
  if (chain === 'Ethereum') return [4, 12];
  if (chain === 'Solana') return [0.1, 0.5];
  return [1, 3];
}

function fmtUsd(n: number): string {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
  return '$' + Math.round(n).toLocaleString('en-US');
}

function fmtRange(low: number, high: number): string {
  const fmt = (n: number) =>
    '$' + (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''));
  return fmt(low) + '–' + fmt(high);
}

// Cost/time closers rotate by slug so 198 plans do not end every step with
// the same two fragments.
function closer(slug: string, salt: number, cost: string, time: string): string {
  return pick(
    [
      `Cost: ${cost}. Time: ${time}.`,
      `Budget: ${cost}; time: ${time}.`,
      `All-in for this step: ${cost}; ${time}.`,
      `This step: ${cost}, ${time}.`,
    ],
    slug,
    salt,
  );
}

// Deterministic phrasing pick, so generic steps do not repeat verbatim
// across the board while every run writes the same bytes.
function pick<T>(options: T[], seedText: string, salt: number): T {
  let hash = salt;
  for (const ch of seedText) hash = (hash * 31 + ch.charCodeAt(0)) % 9973;
  return options[hash % options.length];
}

export interface FarmContext {
  implied: number;
  impliedLow: number;
  impliedHigh: number;
  anchor: Anchor;
  globalMedian: number;
}

export function farmPlan(p: SnapProtocol, ageDays: number, ctx: FarmContext): string[] {
  const name = p.name;
  const category = p.category ?? 'uncategorised';
  const chain = p.chains[0] ?? 'Ethereum';
  const vehicle = vehicleFor(p.category);
  const weekly = weeklyFor(p.category);
  const deposit = depositFor(p.tvl_usd);
  const [gasLow, gasHigh] = gasRange(chain);
  const change = p.change_7d;
  const hot = change !== null && change > 40;
  const cold = change !== null && change < -20;
  const veteran = ageDays > 730;
  const young = ageDays < 180;
  const holdMin = young ? 30 : veteran ? 60 : 45;
  const holdRec = young ? 45 : veteran ? 90 : 60;
  const weeks = Math.ceil(holdRec / 7);
  const movesPerWeek = hot ? 2 : 1;
  const weeklyMoves = weeks * movesPerWeek;
  const oppCost = (deposit * MODEL_PARAMS.opportunity_rate * holdRec) / 365;
  const costLow = gasLow * (2 + weeklyMoves) + oppCost;
  const costHigh = gasHigh * (2 + weeklyMoves) + oppCost;
  const steps: string[] = [];

  steps.push(
    pick(
      [
        `Open a fresh wallet for this farm alone and write its recovery phrase on paper, never in a screenshot. Fund it on ${chain} only. ${closer(p.slug, 11, '$0 to create plus ' + fmtRange(gasLow, gasHigh) + ' of gas for the first move', '5 minutes')}`,
        `Make a dedicated wallet for ${name} and keep its recovery phrase offline, on paper. One wallet per farm keeps the record clean. ${closer(p.slug, 11, '$0 to create plus ' + fmtRange(gasLow, gasHigh) + ' of gas to start', '5 minutes')}`,
        `Start from a clean wallet that will hold only this position, recovery phrase on paper. You will use it on ${chain}. ${closer(p.slug, 11, '$0 to create plus ' + fmtRange(gasLow, gasHigh) + ' of gas for the first transaction', '5 minutes')}`,
      ],
      p.slug,
      1,
    ),
  );

  // The anchor step: the number, where it came from, and the low end the
  // plan is sized against.
  if (ctx.anchor.fallback) {
    steps.push(
      `${pick(['Size it by the low end.', 'Start from the low end, not the headline.', 'Read the range before the number.'], p.slug, 5)} The radar values ${name} at ${fmtUsd(ctx.implied)}, but no launched ${category} peer records a market cap, so its base falls back to the all-category median ${ctx.globalMedian.toFixed(3)}× TVL and the honest range is ${fmtUsd(ctx.impliedLow)}–${fmtUsd(ctx.impliedHigh)}. Treat the headline as a placeholder, not a measurement. ${closer(p.slug, 12, 'nothing but the reading', '2 minutes')}`,
    );
  } else {
    steps.push(
      `${pick(['Size it by the low end.', 'Start from the low end, not the headline.', 'Read the range before the number.'], p.slug, 5)} The radar values ${name} at ${fmtUsd(ctx.implied)} (range ${fmtUsd(ctx.impliedLow)}–${fmtUsd(ctx.impliedHigh)}): launched ${category} peers trade at a median ${(ctx.anchor.median_ratio as number).toFixed(2)}× TVL (n=${ctx.anchor.n}), shrunk to a base of ${ctx.anchor.base.toFixed(2)}× at ${Math.round(ctx.anchor.weight * 100)}% anchor weight. ${pick(['The plan below only has to clear its own costs, not the headline.','Judge the plan against its costs, not against that headline.','The farm has to beat its own bill, not the point estimate.'], p.slug, 6)} ${closer(p.slug, 12, 'nothing but the reading', '2 minutes')}`,
    );
  }

  if (p.chains.length >= 4) {
    steps.push(
      `Put the first $${deposit} into ${name}'s ${vehicle} on ${chain} and leave it be. ${closer(p.slug, 13, '$' + deposit + ' of capital plus ' + fmtRange(gasLow, gasHigh) + ' of gas', '15 minutes to set up')}`,
    );
    const named = p.chains.slice(1, 4).join(', ');
    steps.push(
      `Spread a second, smaller stake: ${name} runs on ${p.chains.length} chains, so add $25–$50 of the same ${vehicle} activity on ${named} over the first fortnight. Activity on several chains is harder to mistake for a single visit. ${closer(p.slug, 14, fmtRange(gasLow * 2, gasHigh * 2) + ' of gas for the extra deposits', '10 minutes each')}`,
    );
  } else if (p.chains.length === 1) {
    steps.push(
      `Put $${deposit} into ${name}'s ${vehicle} on ${chain}, its only chain, and leave it be. Single-chain means concentration risk: if ${chain} fees spike, every move below costs more, so batch them. ${closer(p.slug, 13, '$' + deposit + ' of capital plus ' + fmtRange(gasLow, gasHigh) + ' of gas', '15 minutes to set up')}`,
    );
  } else {
    steps.push(
      `Put $${deposit} into ${name}'s ${vehicle} on ${chain} and leave it be. It also runs on ${p.chains.slice(1, 3).join(' and ')}, so a second small deposit there is an option if fees allow. ${closer(p.slug, 13, '$' + deposit + ' of capital plus ' + fmtRange(gasLow, gasHigh) + ' of gas', '15 minutes to set up')}`,
    );
  }

  if (hot) {
    steps.push(
      `Move twice a week while it is hot: TVL is up ${(change as number).toFixed(1)}% in seven days, so ${weekly}, twice a week, small each time. A hot window can close fast; frequency beats size here. ${closer(p.slug, 15, fmtRange(gasLow * 2, gasHigh * 2) + ' of gas a week', '10 minutes a move')}`,
    );
  } else if (cold) {
    steps.push(
      `Move once a week, and do not chase it: TVL is down ${Math.abs(change as number).toFixed(1)}% in seven days, so ${weekly} once a week and keep top-ups small until the slide stops. ${closer(p.slug, 15, fmtRange(gasLow, gasHigh) + ' of gas a week', '10 minutes a week')}`,
    );
  } else {
    steps.push(
      pick(
        [
          `Once a week, ${weekly}, so the position stays active instead of looking like a single visit. ${closer(p.slug, 15, fmtRange(gasLow, gasHigh) + ' of gas a week', '10 minutes a week')}`,
          `Keep a weekly rhythm: ${weekly}. Regular small activity is the record a snapshot rewards. ${closer(p.slug, 15, fmtRange(gasLow, gasHigh) + ' of gas a week', '10 minutes a week')}`,
        ],
        p.slug,
        2,
      ),
    );
  }

  if (veteran) {
    steps.push(
      `Hold for consistency, not volume: ${name} has run ${Math.floor(ageDays / 365)} years with no token recorded, so a steady position over ${holdMin}–${holdRec} days says more than one large deposit. ${closer(p.slug, 16, 'the $' + deposit + ' locked, about $' + oppCost.toFixed(2) + ' of opportunity cost at 5% a year', holdMin + ' days minimum, ' + holdRec + ' recommended')}`,
    );
  } else if (young) {
    steps.push(
      `Hold ${holdMin}–${holdRec} days, then re-check: ${name} has only been tracked ${ageDays} days, so re-read its TVL monthly and walk away if it halves. A young protocol has to earn a longer hold. ${closer(p.slug, 16, 'the $' + deposit + ' stays in, about $' + oppCost.toFixed(2) + ' of opportunity cost at 5% a year', holdMin + ' days minimum, ' + holdRec + ' recommended')}`,
    );
  } else {
    steps.push(
      `${pick([`Keep the position open ${holdMin}–${holdRec} days, so the activity spans more than one snapshot instead of a single visit.`,`Stay in for ${holdMin}–${holdRec} days; a position that spans snapshots reads differently from a one-day visit.`,`Hold ${holdMin}–${holdRec} days at least — duration is the signal a single deposit cannot fake.`], p.slug, 8)} ${closer(p.slug, 16, 'the $' + deposit + ' stays in the position, about $' + oppCost.toFixed(2) + ' of opportunity cost at 5% a year', holdMin + ' days minimum, ' + holdRec + ' recommended')}`,
    );
  }

  // The don't step, chosen by the row's weakest signal.
  if (change !== null && change > MODEL_PARAMS.growth_clamp) {
    steps.push(
      `Do not size up because TVL jumped ${change.toFixed(1)}% in a week. The model clamps seven-day growth at +60% before it touches the value; clamp your own enthusiasm the same way and keep the deposit at $${deposit}. ${closer(p.slug, 17, '$0', 'none')}`,
    );
  } else if (!ctx.anchor.fallback && ctx.anchor.weight < 0.25) {
    steps.push(
      `Do not trust the headline number: the ${category} anchor rests on ${ctx.anchor.n} launched peer${ctx.anchor.n === 1 ? '' : 's'}, an anchor weight of only ${Math.round(ctx.anchor.weight * 100)}%, so ${fmtUsd(ctx.implied)} is mostly the all-category median talking. Farm it for the option, not the estimate. ${closer(p.slug, 17, '$0', 'none')}`,
    );
  } else if (ctx.anchor.fallback) {
    steps.push(
      `Do not pay for certainty this row does not have: with no launched ${category} peer to anchor to, keep the stake at $${deposit} and never add a second deposit to chase the ${fmtUsd(ctx.implied)} headline. ${closer(p.slug, 17, '$0', 'none')}`,
    );
  } else if (p.tvl_usd >= 1_000_000_000) {
    steps.push(
      `Do not expect a large share: at ${fmtUsd(p.tvl_usd)} of TVL, many wallets are ahead of a $${deposit} farm. The case for ${name} is that the plan is cheap, not that the slice will be big. ${closer(p.slug, 17, '$0', 'none')}`,
    );
  } else if (young) {
    steps.push(
      `Do not lock up longer than ${holdRec} days on a protocol tracked for ${ageDays} days. Young protocols die quietly; keep the exit short and the deposit at $${deposit} until it has a longer record. ${closer(p.slug, 17, '$0', 'none')}`,
    );
  } else {
    steps.push(
      pick(
        [
          `Do not use a second wallet to multiply the farm. One wallet, one record: splitting $${deposit} across wallets buys gas bills, not standing. ${closer(p.slug, 17, '$0', 'none')}`,
          `Do not chase points multipliers with leverage or borrowed funds. The deposit is $${deposit} because the plan is meant to stay cheap; leverage breaks that. ${closer(p.slug, 17, '$0', 'none')}`,
        ],
        p.slug,
        3,
      ),
    );
  }

  steps.push(
    pick(
      [
        `When ${name} opens a points or rewards page, use only the link it publishes itself, and ${pick(['never pay a fee to claim.','treat any claim fee as a scam.','walk away from any page that charges to claim.'], p.slug, 9)} Check ${veteran ? 'monthly' : 'every two weeks'}; a claim window is the one deadline that matters. ${closer(p.slug, 18, 'nothing to check', '10 minutes')}`,
        `Watch for a points or rewards page from ${name} itself, and ignore every other link that claims to be one. ${pick(['Never pay to claim.','A real claim never asks for a fee.','If claiming costs money, it is not the real claim.'], p.slug, 9)} Check ${veteran ? 'monthly' : 'every two weeks'}. ${closer(p.slug, 18, 'nothing to check', '10 minutes')}`,
      ],
      p.slug,
      4,
    ),
  );

  steps.push(
    `${pick(['Log the wallet, dates and every transaction, and plan the exit first: unstake, wait out any lock, then withdraw.','Keep a farm log — wallet, dates, transactions — and write the exit down now: unstake, wait out any lock, withdraw.','Record every move with its date, and decide the exit before you need it: unstake, sit out any lock, then withdraw.'], p.slug, 7)} All-in, this plan costs ${fmtRange(costLow, costHigh)} (gas plus capital locked at 5% a year, deposit returned), so it pays for itself if a launch ever values one active wallet above that. ${closer(p.slug, 19, 'the log only', '5 minutes')}`,
  );

  for (const step of steps) {
    if (step.length < 20 || step.length > 600) {
      throw new Error(`farm step for ${p.slug} runs ${step.length} chars: ${step}`);
    }
  }
  return steps;
}

// --- Board ----------------------------------------------------------------

export function buildBoard(snapshot: SnapshotDoc): BuiltBoard {
  const watchlist = new Set(snapshot.watchlist);
  const peers = snapshot.protocols.filter(isLaunchedPeer);
  const ages = new Map(snapshot.protocols.map((p) => [p.slug, ageInDays(p.listed_at, snapshot.as_of)]));
  const anchorSet = buildAnchors(peers, MODEL_PARAMS.shrink_k);
  const validation = validate(peers, ages, anchorSet);

  const rows: BoardRow[] = [];
  for (const p of snapshot.protocols) {
    if (!isRankable(p)) continue;
    const ageDays = ages.get(p.slug) ?? 0;
    const anchor = anchorFor(anchorSet, p.category);
    const growth = growthMultiplier(p.change_7d, MODEL_PARAMS.growth_weight);
    const maturity = maturityMultiplier(ageDays);
    const implied = Math.round(p.tvl_usd * anchor.base * growth * maturity);
    const impliedLow = Math.round(implied * validation.residual_q25_mult);
    const impliedHigh = Math.round(implied * validation.residual_q75_mult);
    rows.push({
      rank: 0,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      token_status: 'pre-token',
      age_days: ageDays,
      implied_value_usd: implied,
      implied_low_usd: impliedLow,
      implied_high_usd: impliedHigh,
      model: {
        base_multiple: anchor.base,
        anchor_n: anchor.n,
        anchor_weight: anchor.weight,
        anchor_median: anchor.median_ratio,
        anchor_fallback: anchor.fallback,
        growth_pct: round4(
          clamp(p.change_7d ?? 0, -MODEL_PARAMS.growth_clamp, MODEL_PARAMS.growth_clamp),
        ),
        growth_multiplier: round4(growth),
        maturity_multiplier: round4(maturity),
        age_days: ageDays,
      },
      farm_steps: farmPlan(p, ageDays, {
        implied,
        impliedLow,
        impliedHigh,
        anchor,
        globalMedian: anchorSet.globalMedian,
      }),
      watch: watchlist.has(p.slug),
    });
  }
  // Highest implied value first; a tie breaks on the slug so the order is
  // the same on every run.
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((row, i) => {
    row.rank = i + 1;
  });

  // The anchor table the model card shows: every category on the board,
  // strongest base first, with how many board rows ride on it.
  const boardCounts = new Map<string | null, number>();
  for (const row of rows) boardCounts.set(row.category, (boardCounts.get(row.category) ?? 0) + 1);
  const anchors = [...boardCounts.keys()]
    .map((category) => ({ ...anchorFor(anchorSet, category), board_rows: boardCounts.get(category) ?? 0 }))
    .sort((a, b) => b.base - a.base || String(a.category).localeCompare(String(b.category)));

  const live: LivePeer[] = peers
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      mcap_usd: p.mcap_usd as number,
      ratio: round4((p.mcap_usd as number) / p.tvl_usd),
      age_days: ages.get(p.slug) ?? 0,
      token_status: 'live' as const,
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd || (a.slug < b.slug ? -1 : 1));

  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    rows,
    live,
    anchors,
    validation,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: rows.filter((r) => !r.watch).length,
    live_size: live.length,
  };
}

// --- Data script ----------------------------------------------------------
// The dashboard's data, as one script it reads with no network: the board
// rows with their farm plans, the launched peers, the anchor table, the
// leave-one-out validation, and the model constants the page quotes.
// Deterministic: JSON in insertion order, no timestamps.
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
    anchors: built.anchors,
    validation: built.validation,
  };
  return 'window.RADAR=' + JSON.stringify(payload) + ';\n';
}
