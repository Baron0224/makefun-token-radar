// Token Radar — the page. Reads window.RADAR (written beside the page by
// main.ts), renders the board, and answers clicks. No network: the data is
// already in the room, and nothing here fetches anything.

const DATA = window.RADAR;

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
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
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
  if (key === 'chains') return row.chains.length;
  if (key === 'name' || key === 'category') return String(row[key] ?? '').toLowerCase();
  return row[key];
}

function compareRows(a, b) {
  const va = sortValue(a, state.sortKey);
  const vb = sortValue(b, state.sortKey);
  if (typeof va === 'string') return va.localeCompare(vb) * state.sortDir;
  return (va - vb) * state.sortDir;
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

function renderStats() {
  const top = DATA.rows[0];
  $('stats').innerHTML =
    '<div><dt>Board</dt><dd>' + DATA.board_size + '</dd></div>' +
    '<div><dt>Watchlist</dt><dd>' + DATA.watchlist_size + '</dd></div>' +
    '<div><dt>Below floor</dt><dd>' + DATA.early_size + '</dd></div>' +
    '<div><dt>Top implied</dt><dd>' + money(top.implied_value_usd) + '</dd></div>' +
    '<div><dt>Snapshot</dt><dd>' + esc(DATA.as_of) + '</dd></div>';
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
      return (
        '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' +
        (r.watch ? '<span class="badge">Watch</span>' : '') +
        '<span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category ?? '—') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + changeClass + '">' + pct(change) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num">' + r.chains.length + '</td>' +
        '<td class="num implied">' + money(r.implied_value_usd) + '</td>' +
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
        '<td class="num implied">' + money(p.mcap_usd) + '</td></tr>',
    )
    .join('');
}

// --- Detail view ----------------------------------------------------------
function peersInCategory(category) {
  return DATA.live.filter((p) => p.category === category).slice(0, 5);
}

function showDetail(slug) {
  const row = DATA.rows.find((r) => r.slug === slug);
  if (!row) {
    detailEl.hidden = true;
    detailEl.innerHTML = '';
    return;
  }
  const m = row.model;
  const base = row.tvl_usd * m.base_multiple;
  const peers = peersInCategory(row.category);
  const peerHtml =
    peers.length > 0
      ? '<ul class="peers">' +
        peers
          .map(
            (p) =>
              '<li><strong>' + esc(p.name) + '</strong> — market cap ' +
              money(p.mcap_usd) + ', TVL ' + money(p.tvl_usd) + '.</li>',
          )
          .join('') +
        '</ul>'
      : '<p class="muted">No live-token peer in this category sits among the sixty largest market caps in the snapshot.</p>';
  detailEl.innerHTML =
    '<button type="button" class="close" id="detail-close">Close</button>' +
    '<h2>#' + row.rank + ' — ' + esc(row.name) + '</h2>' +
    '<p class="sub">' + esc(row.category ?? 'Uncategorised') + ' · ' +
    esc(row.chains.join(', ')) + ' · tracked since ' +
    (row.listed_at ? esc(row.listed_at) : 'unknown date') + ' · ' +
    (row.watch ? 'on the watchlist' : 'below the watchlist floor') + '</p>' +
    '<h3>Where the implied value comes from</h3>' +
    '<div class="parts">' +
    '<div class="part"><div class="label">Base · TVL × 0.25</div><div class="value">' + money(base) + '</div><div class="note">TVL ' + moneyFull(row.tvl_usd) + '</div></div>' +
    '<div class="part"><div class="label">Growth · 7d ' + pct(row.change_7d) + '</div><div class="value">× ' + m.growth_multiplier + '</div><div class="note">change clamped to −60% … +120%</div></div>' +
    '<div class="part"><div class="label">Maturity · ' + ageText(row.age_days) + '</div><div class="value">× ' + m.maturity_multiplier + '</div><div class="note">0.6 new, 1.0 at three years</div></div>' +
    '<div class="part"><div class="label">Breadth · ' + row.chains.length + ' chains</div><div class="value">× ' + m.breadth_multiplier + '</div><div class="note">+2% per extra chain, nine max</div></div>' +
    '<div class="part"><div class="label">Implied value</div><div class="value">' + money(row.implied_value_usd) + '</div><div class="note">the entry’s own claim, not a price</div></div>' +
    '</div>' +
    '<h3>How to farm it</h3>' +
    '<ol class="steps">' +
    row.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') +
    '</ol>' +
    '<h3>Live-token peers in ' + esc(row.category ?? 'this category') + '</h3>' +
    peerHtml;
  detailEl.hidden = false;
  $('detail-close').addEventListener('click', closeDetail);
  detailEl.scrollIntoView({ behavior: 'auto', block: 'start' });
}

function closeDetail() {
  detailEl.hidden = true;
  detailEl.innerHTML = '';
  if (window.location.hash.startsWith('#/detail/')) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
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
  fillSelects();
  renderBoard();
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
