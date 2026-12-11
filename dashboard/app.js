// Token Radar — the page. Reads window.RADAR (written beside the page by
// main.ts), renders the board, and answers clicks. No network: the data is
// already in the room, and nothing here fetches anything. Every figure on
// the model card comes from the data file, which the model computed from
// the snapshot at run time — the page quotes no number of its own.

const DATA = window.RADAR;
const V = DATA.validation;
const P = DATA.model;

const $ = (id) => document.getElementById(id);
const rowsEl = $('rows');
const liveRowsEl = $('live-rows');
const detailEl = $('detail');
const boardView = $('board-view');
const liveView = $('live-view');
const controlsEl = $('controls');

function esc(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function money(n) {
  if (n === null || n === undefined) return '—';
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
  return '$' + Math.round(n).toLocaleString('en-US');
}

function moneyFull(n) {
  return '$' + Math.round(n).toLocaleString('en-US');
}

function pct(n) {
  if (n === null || n === undefined) return '—';
  const sign = n > 0 ? '+' : '';
  return sign + n.toFixed(1) + '%';
}

function ageText(days) {
  if (days === 0) return 'new';
  if (days < 365) return days + 'd';
  const years = Math.floor(days / 365);
  const rest = days % 365;
  return rest === 0 ? years + 'y' : years + 'y ' + rest + 'd';
}

function mult(x) {
  return x.toFixed(2) + '×';
}

// --- State: filters from the address bar, so a filtered view is a link.
const params = new URLSearchParams(window.location.search);
const state = {
  q: params.get('q') || '',
  cat: params.get('cat') || '',
  chain: params.get('chain') || '',
  watch: params.get('watch') === '1',
  tab: params.get('tab') === 'live' ? 'live' : 'board',
  sortKey: params.get('sort') || 'rank',
  sortDir: params.get('dir') === 'desc' ? -1 : 1,
};

function sortValue(row, key) {
  if (key === 'anchor_weight') return row.model.anchor_weight;
  if (key === 'name' || key === 'category') return String(row[key] ?? '').toLowerCase();
  return row[key];
}

function compareRows(a, b) {
  const va = sortValue(a, state.sortKey);
  const vb = sortValue(b, state.sortKey);
  if (typeof va === 'string') return va.localeCompare(vb) * state.sortDir;
  return ((va ?? -Infinity) - (vb ?? -Infinity)) * state.sortDir;
}

function filteredRows() {
  const q = state.q.trim().toLowerCase();
  return DATA.rows
    .filter((r) => !state.watch || r.watch)
    .filter((r) => !state.cat || r.category === state.cat)
    .filter((r) => !state.chain || r.chains.includes(state.chain))
    .filter(
      (r) =>
        !q || r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q),
    )
    .sort(compareRows);
}

// One log scale for every interval bar, so widths compare across rows.
const LOG_MIN = Math.min(...DATA.rows.map((r) => Math.log10(Math.max(r.implied_low_usd, 1))));
const LOG_MAX = Math.max(...DATA.rows.map((r) => Math.log10(r.implied_high_usd)));
function logPct(value) {
  return ((Math.log10(Math.max(value, 1)) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * 100;
}

function intervalBar(row) {
  const left = logPct(row.implied_low_usd);
  const width = Math.max(logPct(row.implied_high_usd) - left, 1);
  const tick = logPct(row.implied_value_usd);
  return (
    '<span class="ibar" title="Leave-one-out interval ' +
    moneyFull(row.implied_low_usd) + ' – ' + moneyFull(row.implied_high_usd) + '">' +
    '<span class="ibar-range" style="left:' + left.toFixed(1) + '%;width:' + width.toFixed(1) + '%"></span>' +
    '<span class="ibar-tick" style="left:' + tick.toFixed(1) + '%"></span></span>'
  );
}

function renderStats() {
  const top = DATA.rows[0];
  $('stats').innerHTML =
    '<div><dt>Board</dt><dd>' + DATA.board_size + '</dd></div>' +
    '<div><dt>Watchlist</dt><dd>' + DATA.watchlist_size + '</dd></div>' +
    '<div><dt>Launched peers</dt><dd>' + DATA.live_size + '</dd></div>' +
    '<div><dt>Top implied</dt><dd>' + money(top.implied_value_usd) + '</dd></div>' +
    '<div><dt>Snapshot</dt><dd>' + esc(DATA.as_of) + '</dd></div>';
}

function renderStrip() {
  $('model-strip').innerHTML =
    '<p class="formula">implied = TVL × base(category) × (1 + clamp(change<sub>7d</sub>, −' +
    P.growth_clamp + ', +' + P.growth_clamp + ') ÷ 100 × ' + P.growth_weight + ') × (' +
    P.maturity_floor + ' + min(age, ' + P.maturity_days + ') ÷ ' + P.maturity_days + ' × ' +
    P.maturity_range + ')</p>' +
    '<p class="strip-note"><strong>base is measured from launched peers in the same category, ' +
    'not chosen</strong> — median market-cap/TVL of the ' + V.live_count + ' protocols that ' +
    'already trade, shrunk toward the all-category median ' + mult(V.global_median) +
    ' by n/(n+' + P.shrink_k + '). Leave-one-out on those peers: median error ' +
    V.vb_median_err.toFixed(3) + ' log<sub>10</sub> for this model, ' +
    V.constant_median_err.toFixed(3) + ' for one constant multiple, ' +
    V.v2_median_err.toFixed(3) + ' for the previous radar-2. The gain is provenance and ' +
    'stability, not magic accuracy — the interval on every row says how wide the error ' +
    'really is. Full audit below the board.</p>';
}

function fillSelects() {
  const cats = [...new Set(DATA.rows.map((r) => r.category))].sort();
  const chains = [...new Set(DATA.rows.flatMap((r) => r.chains))].sort();
  for (const c of cats) {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    $('cat').appendChild(opt);
  }
  for (const c of chains) {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    $('chain').appendChild(opt);
  }
  $('q').value = state.q;
  $('cat').value = state.cat;
  $('chain').value = state.chain;
  $('watch').checked = state.watch;
}

function renderBoard() {
  const rows = filteredRows();
  $('count').textContent =
    'Showing ' + rows.length + ' of ' + DATA.rows.length + ' protocols';
  rowsEl.innerHTML = rows
    .map((r) => {
      const change = r.change_7d;
      const changeClass = change === null ? 'muted' : change >= 0 ? 'pos' : 'neg';
      const anchor = r.model.anchor_fallback
        ? '<span class="muted">fallback</span>'
        : Math.round(r.model.anchor_weight * 100) + '% · n=' + r.model.anchor_n;
      return (
        '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' +
        (r.watch ? '<span class="badge">Watch</span>' : '') +
        '<span class="slug">' + esc(r.slug) + ' · ' + r.chains.length +
        (r.chains.length === 1 ? ' chain' : ' chains') + '</span></td>' +
        '<td>' + esc(r.category ?? '—') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + changeClass + '">' + pct(change) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num">' + anchor + '</td>' +
        '<td class="num implied-cell"><span class="implied">' + money(r.implied_value_usd) +
        '</span> <span class="range">' + money(r.implied_low_usd) + '–' +
        money(r.implied_high_usd) + '</span>' + intervalBar(r) + '</td>' +
        '</tr>'
      );
    })
    .join('');
  document.querySelectorAll('#board th[data-sort]').forEach((th) => {
    th.classList.toggle('sorted', th.dataset.sort === state.sortKey);
    th.classList.toggle('desc', th.dataset.sort === state.sortKey && state.sortDir === -1);
  });
}

function renderLive() {
  liveRowsEl.innerHTML = DATA.live
    .map(
      (p, i) =>
        '<tr><td class="num">' + (i + 1) + '</td>' +
        '<td><span class="name">' + esc(p.name) + '</span>' +
        '<span class="slug">' + esc(p.slug) + '</span></td>' +
        '<td>' + esc(p.category ?? '—') + '</td>' +
        '<td class="num">' + money(p.tvl_usd) + '</td>' +
        '<td class="num implied">' + money(p.mcap_usd) + '</td>' +
        '<td class="num">' + mult(p.ratio) + '</td></tr>',
    )
    .join('');
}

// --- Detail view ----------------------------------------------------------
// The anchor, drawn: every launched peer in the category as a dot at its
// market-cap/TVL ratio on a log scale, the category median, and the base
// the model actually uses after shrinkage.
function anchorPlot(row) {
  const fallback = row.model.anchor_fallback;
  const peers = fallback
    ? DATA.live
    : DATA.live.filter((p) => p.category === row.category);
  const width = 640;
  const height = 92;
  const lo = Math.log10(0.01);
  const hi = Math.log10(10);
  const x = (ratio) =>
    30 + ((Math.log10(Math.min(Math.max(ratio, 0.01), 10)) - lo) / (hi - lo)) * (width - 60);
  const dots = peers
    .map((p, i) => {
      const y = 18 + ((i * 37) % 44);
      return (
        '<circle cx="' + x(p.ratio).toFixed(1) + '" cy="' + y + '" r="3.2" class="dot">' +
        '<title>' + esc(p.name) + ' — ' + mult(p.ratio) + '</title></circle>'
      );
    })
    .join('');
  const baseX = x(row.model.base_multiple);
  const medianX = row.model.anchor_median !== null ? x(row.model.anchor_median) : null;
  const close = medianX !== null && Math.abs(medianX - baseX) < 90;
  const medianMark =
    medianX !== null
      ? '<line x1="' + medianX.toFixed(1) + '" y1="8" x2="' + medianX.toFixed(1) +
        '" y2="68" class="mark-median"/>' +
        '<text x="' + (close ? medianX - 5 : medianX).toFixed(1) +
        '" y="82" class="mark-label" text-anchor="' + (close ? 'end' : 'middle') +
        '">median ' + mult(row.model.anchor_median) + '</text>'
      : '';
  const baseMark =
    '<line x1="' + baseX.toFixed(1) + '" y1="8" x2="' + baseX.toFixed(1) +
    '" y2="68" class="mark-base"/>' +
    '<text x="' + (close ? baseX + 5 : baseX).toFixed(1) +
    '" y="82" class="mark-label base-label" text-anchor="' + (close ? 'start' : 'middle') +
    '">base used ' + mult(row.model.base_multiple) + '</text>';
  const ticks = [0.01, 0.1, 1, 10]
    .map(
      (t) =>
        '<text x="' + x(t).toFixed(1) + '" y="70" class="tick-label" text-anchor="middle">' +
        t + '×</text>',
    )
    .join('');
  return (
    '<svg class="anchor-plot" viewBox="0 0 ' + width + ' ' + height +
    '" role="img" aria-label="Launched peer market cap to TVL ratios">' +
    dots + medianMark + baseMark + ticks + '</svg>' +
    '<p class="muted plot-note">' +
    (fallback
      ? 'No launched ' + esc(row.category ?? 'uncategorised') +
        ' peer records a market cap, so the base falls back to the all-category median ' +
        mult(V.global_median) + '. Dots: all ' + peers.length + ' launched peers.'
      : 'Dots: the ' + peers.length + ' launched ' + esc(row.category ?? '') +
        ' peer' + (peers.length === 1 ? '' : 's') +
        ' at their real market-cap/TVL ratio (log scale). The base is the median shrunk ' +
        'toward the all-category ' + mult(V.global_median) + ' at ' +
        Math.round(row.model.anchor_weight * 100) + '% anchor weight.') +
    '</p>'
  );
}

function showDetail(slug) {
  const row = DATA.rows.find((r) => r.slug === slug);
  if (!row) {
    detailEl.hidden = true;
    detailEl.innerHTML = '';
    return;
  }
  const m = row.model;
  const baseValue = row.tvl_usd * m.base_multiple;
  const peers = DATA.live.filter((p) => p.category === row.category).slice(0, 5);
  const peerHtml =
    peers.length > 0
      ? '<ul class="peers">' +
        peers
          .map(
            (p) =>
              '<li><strong>' + esc(p.name) + '</strong> — market cap ' +
              money(p.mcap_usd) + ', TVL ' + money(p.tvl_usd) + ', ratio ' +
              mult(p.ratio) + '.</li>',
          )
          .join('') +
        '</ul>'
      : '<p class="muted">No launched peer in this category records a market cap in the snapshot.</p>';
  detailEl.innerHTML =
    '<button type="button" class="close" id="detail-close">Close</button>' +
    '<h2>#' + row.rank + ' — ' + esc(row.name) + '</h2>' +
    '<p class="sub">' + esc(row.category ?? 'Uncategorised') + ' · ' +
    esc(row.chains.join(', ')) + ' · tracked since ' +
    (row.listed_at ? esc(row.listed_at) : 'unknown date') + ' · ' +
    (row.watch ? 'on the watchlist' : 'below the watchlist floor') + '</p>' +
    '<h3>Where the implied value comes from</h3>' +
    '<div class="parts">' +
    '<div class="part"><div class="label">Base · TVL × ' + mult(m.base_multiple) + '</div>' +
    '<div class="value">' + money(baseValue) + '</div><div class="note">TVL ' +
    moneyFull(row.tvl_usd) + '; ' +
    (m.anchor_fallback
      ? 'all-category median, no category anchor'
      : 'category median ' + mult(m.anchor_median) + ' (n=' + m.anchor_n + '), ' +
        Math.round(m.anchor_weight * 100) + '% anchor weight') +
    '</div></div>' +
    '<div class="part"><div class="label">Growth tilt · 7d ' + pct(row.change_7d) + '</div>' +
    '<div class="value">× ' + m.growth_multiplier + '</div>' +
    '<div class="note">clamped ±' + P.growth_clamp + '%, weight ' + P.growth_weight +
    ': at most ±' + Math.round(P.growth_clamp * P.growth_weight) + '%</div></div>' +
    '<div class="part"><div class="label">Maturity · ' + ageText(row.age_days) + '</div>' +
    '<div class="value">× ' + m.maturity_multiplier + '</div>' +
    '<div class="note">' + P.maturity_floor + ' new, 1.0 at three years; a stated prior</div></div>' +
    '<div class="part"><div class="label">Implied value</div>' +
    '<div class="value">' + money(row.implied_value_usd) + '</div>' +
    '<div class="note">leave-one-out interval ' + money(row.implied_low_usd) + '–' +
    money(row.implied_high_usd) + '; conditional on a launch</div></div>' +
    '</div>' +
    anchorPlot(row) +
    '<h3>How to farm it</h3>' +
    '<ol class="steps">' +
    row.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') +
    '</ol>' +
    '<h3>Launched peers in ' + esc(row.category ?? 'this category') + ' (validation set)</h3>' +
    peerHtml;
  detailEl.hidden = false;
  boardView.hidden = true;
  controlsEl.hidden = true;
  $('model-strip').hidden = true;
  $('detail-close').addEventListener('click', closeDetail);
  window.scrollTo(0, 0);
}

function closeDetail() {
  detailEl.hidden = true;
  detailEl.innerHTML = '';
  boardView.hidden = state.tab !== 'board';
  controlsEl.hidden = state.tab !== 'board';
  $('model-strip').hidden = false;
  if (window.location.hash.startsWith('#/detail/')) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}

// --- Model card -------------------------------------------------------------
function validationBars() {
  const entries = [
    ['radar-3, category-anchored', V.vb_median_err, V.vb_within_3x],
    ['One constant, ' + mult(V.global_median) + ' × TVL', V.constant_median_err, V.constant_within_3x],
    ['radar-2, previous model', V.v2_median_err, V.v2_within_3x],
  ];
  const max = Math.max(...entries.map((e) => e[1])) * 1.08;
  return entries
    .map(
      ([label, err, within]) =>
        '<div class="vbar-row"><span class="vbar-label">' + esc(label) + '</span>' +
        '<span class="vbar-track"><span class="vbar-fill" style="width:' +
        ((err / max) * 100).toFixed(1) + '%"></span></span>' +
        '<span class="vbar-num">' + err.toFixed(3) + ' · ' +
        Math.round(within * 100) + '% within 3×</span></div>',
    )
    .join('');
}

function gridTable() {
  const head =
    '<tr><th>shrink k \\ growth w</th>' +
    V.grid_gws.map((gw) => '<th class="num">' + gw + '</th>').join('') + '</tr>';
  const body = V.grid_ks
    .map(
      (k, i) =>
        '<tr><th>' + k + '</th>' +
        V.grid_median_err[i]
          .map((err, j) => {
            const chosen = k === P.shrink_k && V.grid_gws[j] === P.growth_weight;
            return '<td class="num' + (chosen ? ' chosen' : '') + '">' + err.toFixed(3) + '</td>';
          })
          .join('') +
        '</tr>',
    )
    .join('');
  return '<table class="mini">' + head + body + '</table>';
}

function anchorTable() {
  const rows = DATA.anchors
    .map(
      (a) =>
        '<tr><td>' + esc(a.category ?? 'Uncategorised') + '</td>' +
        '<td class="num">' + a.board_rows + '</td>' +
        '<td class="num">' + (a.fallback ? '0 — fallback' : a.n) + '</td>' +
        '<td class="num">' + (a.median_ratio === null ? '—' : mult(a.median_ratio)) + '</td>' +
        '<td class="num">' + (a.fallback ? '0%' : Math.round(a.weight * 100) + '%') + '</td>' +
        '<td class="num implied">' + mult(a.base) + (a.clamped ? ' *' : '') + '</td></tr>',
    )
    .join('');
  const anyClamped = DATA.anchors.some((a) => a.clamped);
  return (
    '<table class="mini anchor-table"><tr><th>Category</th><th class="num">Board rows</th>' +
    '<th class="num">Launched peers n</th><th class="num">Median mcap/TVL</th>' +
    '<th class="num">Anchor weight</th><th class="num">Base used</th></tr>' +
    rows + '</table>' +
    '<p class="muted">' +
    (anyClamped
      ? '* clamped to [' + P.base_min + ', ' + P.base_max + '] after shrinkage.'
      : 'No category base hit the [' + P.base_min + ', ' + P.base_max +
        '] clamp after shrinkage; the clamp is a guardrail, not an input.') +
    ' Categories with no launched peer use the all-category median and are labelled fallback wherever they appear.</p>'
  );
}

function renderModel() {
  $('model-body').innerHTML =
    '<div class="model-grid">' +
    '<div class="model-block"><h3>The formula</h3>' +
    '<p class="formula">implied = round( TVL × base(category) × (1 + clamp(change<sub>7d</sub>, −' +
    P.growth_clamp + ', +' + P.growth_clamp + ') ÷ 100 × ' + P.growth_weight + ') × (' +
    P.maturity_floor + ' + min(age, ' + P.maturity_days + ') ÷ ' + P.maturity_days + ' × ' +
    P.maturity_range + ') )</p>' +
    '<ul>' +
    '<li><strong>Base, measured.</strong> base(category) is the median market-cap/TVL of the ' +
    'category&rsquo;s launched peers, shrunk in log space toward the all-category median ' +
    mult(V.global_median) + ' with weight n/(n+' + P.shrink_k + '), clamped to [' +
    P.base_min + ', ' + P.base_max + ']. Thin categories mostly quote the global median, ' +
    'and the Anchor column shows by how much.</li>' +
    '<li><strong>Growth is a tilt, not a driver.</strong> Seven-day change, clamped ±' +
    P.growth_clamp + '% at weight ' + P.growth_weight + ', moves a value by at most ±' +
    Math.round(P.growth_clamp * P.growth_weight) + '%. Leave-one-out says it earns ' +
    'nothing: median error ' + V.vb_median_err.toFixed(3) + ' with it, ' +
    V.no_growth_median_err.toFixed(3) + ' without. It stays, bounded, because a board ' +
    'should still lean toward a protocol that is heating up.</li>' +
    '<li><strong>Maturity is a prior, labelled.</strong> Age runs ' + P.maturity_floor +
    ' → 1.0 over three years. Among launched peers with a listed date (n=' + V.maturity_n +
    '), age barely correlates with market-cap/TVL (Spearman ' +
    V.maturity_spearman.toFixed(2) + '); the ramp states a belief — longer pre-token run, ' +
    'stronger launch expectation — and leave-one-out happens to keep it (' +
    V.vb_median_err.toFixed(3) + ' with, ' + V.no_maturity_median_err.toFixed(3) +
    ' without), mostly as shrinkage.</li>' +
    '<li><strong>Conditional on launch.</strong> Launched peers&rsquo; ratios describe ' +
    'protocols whose token did launch and trade. An implied value reads: <em>if</em> this ' +
    'protocol launches with its record as it stands, launched peers suggest this scale. ' +
    'It is never a price and never a launch prediction.</li>' +
    '<li><strong>What this model cannot see:</strong> audits, testnets, mainnet launches, ' +
    'fundraising, team — the snapshot carries none of it, so none of it is claimed. Only ' +
    'TVL, seven-day change, listed date, category and chains go in; no name is hardcoded.</li>' +
    '</ul></div>' +
    '<div class="model-block"><h3>Leave-one-out validation</h3>' +
    '<p>Each of the ' + V.live_count + ' launched peers is treated as pre-token in turn, ' +
    'excluded from its own anchor, and predicted. Median |log<sub>10</sub> error| and the ' +
    'share predicted within 3× of the real market cap:</p>' +
    validationBars() +
    '<p>Read honestly: anchoring beats one constant by a hair (' +
    V.vb_median_err.toFixed(3) + ' vs ' + V.constant_median_err.toFixed(3) +
    ') and the old model by more (' + V.v2_median_err.toFixed(3) +
    '). Market caps are noisy; a median error of ' + V.vb_median_err.toFixed(2) +
    ' log<sub>10</sub> is roughly a ' + Math.pow(10, V.vb_median_err).toFixed(1) +
    '× miss. That is why every row carries an interval: the 25th–75th percentile of ' +
    'these residuals is ×' + V.residual_q25_mult.toFixed(2) + ' to ×' +
    V.residual_q75_mult.toFixed(2) + ' around the point value (median residual ×' +
    V.residual_median_mult.toFixed(2) + ').</p>' +
    '<p>The two tuned constants, k and growth weight, were picked on this grid — twelve ' +
    'combinations, the chosen cell marked. With two parameters and a flat neighbourhood, ' +
    'there is little room to overfit; k=16 scores a touch better and was rejected because ' +
    'it shrinks the category story away.</p>' +
    gridTable() +
    '</div>' +
    '</div>' +
    '<h3 class="anchor-heading">Category anchors</h3>' +
    '<p class="measured"><strong>base is measured from launched peers in the same category, not chosen</strong></p>' +
    anchorTable();
}

// --- Tabs -------------------------------------------------------------------
function setTab(tab) {
  state.tab = tab;
  const board = tab === 'board';
  $('tab-board').classList.toggle('active', board);
  $('tab-live').classList.toggle('active', !board);
  detailEl.hidden = true;
  detailEl.innerHTML = '';
  boardView.hidden = !board;
  controlsEl.hidden = !board;
  liveView.hidden = board;
  if (!board) renderLive();
}

// --- Wiring -----------------------------------------------------------------
function init() {
  if (!DATA || !Array.isArray(DATA.rows)) {
    document.querySelector('main').innerHTML =
      '<p class="lede">No data loaded. This page reads data.js beside it.</p>';
    return;
  }
  renderStats();
  renderStrip();
  fillSelects();
  renderBoard();
  renderModel();
  setTab(state.tab);

  $('q').addEventListener('input', (e) => {
    state.q = e.target.value;
    renderBoard();
  });
  $('cat').addEventListener('change', (e) => {
    state.cat = e.target.value;
    renderBoard();
  });
  $('chain').addEventListener('change', (e) => {
    state.chain = e.target.value;
    renderBoard();
  });
  $('watch').addEventListener('change', (e) => {
    state.watch = e.target.checked;
    renderBoard();
  });
  document.querySelectorAll('#board th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.sortKey === key) {
        state.sortDir = -state.sortDir;
      } else {
        state.sortKey = key;
        state.sortDir = key === 'name' || key === 'category' ? 1 : -1;
        if (key === 'rank') state.sortDir = 1;
      }
      renderBoard();
    });
  });
  rowsEl.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-slug]');
    if (tr) showDetail(tr.dataset.slug);
  });
  $('tab-board').addEventListener('click', () => setTab('board'));
  $('tab-live').addEventListener('click', () => setTab('live'));

  // A detail view is a link: #/detail/<slug> opens it on load.
  const hash = window.location.hash;
  if (hash.startsWith('#/detail/')) {
    showDetail(decodeURIComponent(hash.slice(9)));
  }
}

init();
