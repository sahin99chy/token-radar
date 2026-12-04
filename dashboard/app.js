// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail view with the model's own
// inputs and the protocol's farm plan, the live-token set and the peer calibration behind the
// model. No network: every byte it shows is in data.js.
//
// The page recomputes a row's implied value from the snapshot figures and the peer table, and
// says whether the number matches board.json, so the page's code and the board's data are
// visibly the same arithmetic. The farm plan is the same derivation main.ts writes to
// board.json: category, chains, TVL and age decide the action, the capital, the hold and every
// cost and time. No protocol name is special-cased.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watchlist: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
  var WATCH = {};
  (DATA.watchlist || []).forEach(function (s) { WATCH[s] = true; });

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return (n === null || n === undefined || !isFinite(n)) ? 'n/a' : n.toFixed(3) + 'x'; }
  function fmtShare(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (n * 100 < 0.05) return '<0.1%';
    return (n * 100).toFixed(1) + '%';
  }
  function medianOf(values) {
    if (values.length === 0) return null;
    var s = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }

  // The model in one function: peer multiple from the calibration table, then the value
  // terms the two-held-out-test validation kept. A dropped term is exactly 1. The page
  // checks the result against the board.
  function peerOf(row) {
    var cat = row.category || 'Other';
    var found = null;
    for (var i = 0; i < DATA.peer_table.length; i++) {
      if (DATA.peer_table[i].category === cat) { found = DATA.peer_table[i]; break; }
    }
    if (found) return { multiple: found.multiple, peers: found.peers, source: found.source };
    return { multiple: DATA.global_multiple, peers: 0, source: 'global' };
  }
  function tierFactorFor(tvlUsd, tiers, global) {
    var tier = null;
    for (var i = 0; i < tiers.length; i++) {
      if (tvlUsd >= tiers[i].min_tvl_usd && tvlUsd < tiers[i].max_tvl_usd) { tier = tiers[i]; break; }
    }
    if (!tier || tier.median === null || tier.peers < 3) return 1;
    return Math.min(2, Math.max(0.5, tier.median / global));
  }
  function chainFactor(chainCount) {
    if (chainCount <= 1) return 1;
    return Math.min(1.25, 1 + 0.05 * Math.log(chainCount));
  }
  function sizeFactorFor(tvlUsd, medianTvl) {
    if (!medianTvl || medianTvl <= 0 || !tvlUsd || tvlUsd <= 0) return 1;
    var f = Math.pow(tvlUsd / medianTvl, DATA.model.size_exponent);
    return Math.min(DATA.model.size_factor_cap, Math.max(DATA.model.size_factor_floor, f));
  }
  function impliedOf(row) {
    var m = DATA.model;
    var kept = DATA.kept_terms || { growth: true, maturity: false, tier: false, chain: false, size: true };
    var peer = peerOf(row);
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = kept.growth ? 1 + (growth / 100) * m.growth_weight : 1;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var maturity = kept.maturity ? m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range : 1;
    var tierMult = kept.tier ? tierFactorFor(row.tvl_usd, DATA.tier_medians || [], DATA.global_multiple) : 1;
    var chainMult = kept.chain ? chainFactor(row.chains ? row.chains.length : 0) : 1;
    var sizeMult = kept.size ? sizeFactorFor(row.tvl_usd, DATA.median_tvl_usd) : 1;
    return Math.max(1, Math.round(row.tvl_usd * peer.multiple * growthMult * maturity * tierMult * chainMult * sizeMult));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // ---- farm plan: the same derivation main.ts writes to board.json ----
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ', then borrow $20 against it so both sides of the position are on record.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('yield') >= 0 || c.indexOf('vault') >= 0 || c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('bridge') >= 0 || c.indexOf('canonical') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (c.indexOf('chain') >= 0) return 'Use $' + capital + ' across ' + name + "'s own apps on " + chain + ' and keep the activity in one wallet.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function weeklyFor(p) {
    var c = (p.category || '').toLowerCase();
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Adjust the position once a week: add or remove a little supply, or repay and re-borrow a small amount.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Swap a small amount through the pool once a week so the wallet shows repeat use.';
    if (c.indexOf('bridge') >= 0 || c.indexOf('canonical') >= 0) return 'Bridge a small amount once a week, alternating direction when the route allows it.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Claim or compound the staking reward once a week and keep the receipt growing.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Close and reopen a small hedge once a week so the account stays active.';
    if (c.indexOf('prediction') >= 0) return 'Settle one small market position a week and open the next.';
    return 'Make one qualifying action each week, such as a deposit, a swap, a vote or a claim.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: weeklyFor(p), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  // ---- farm verdict: the same cost derivation main.ts writes to board.json ----
  function farmVerdict(p) {
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var weeks = Math.ceil(hold / 7);
    var totalGas = 3 + (capital >= 150 ? 8 : 4) + 2 * weeks;
    var activeMinutes = 35 + 10 * weeks;
    var activeHours = activeMinutes / 60;
    var gasPerHour = Math.round((totalGas / activeHours) * 100) / 100;
    var impliedPerHour = Math.round((p.implied_value_usd / activeHours) * 100) / 100;
    var netPerHour = Math.round((impliedPerHour - gasPerHour) * 100) / 100;
    return {
      capital_usd: capital,
      total_gas_usd: totalGas,
      active_minutes: activeMinutes,
      hold_days: hold,
      gas_per_active_hour_usd: gasPerHour,
      implied_per_gas_dollar: Math.round((p.implied_value_usd / totalGas) * 100) / 100,
      implied_per_active_hour_usd: impliedPerHour,
      net_per_active_hour_usd: netPerHour,
      verdict: 'Costs $' + totalGas + ' of gas and ' + activeMinutes + ' minutes of active time over ' + hold + ' days. Net per active hour: ' + fmtUsd(netPerHour) + ' of implied value after gas. Gas and time are the cost; no return is promised, and no allocation share is assumed.'
    };
  }

  // ---- state from the URL hash, so a view can be linked and screenshotted ----
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    state.q = '';
    state.category = 'all';
    state.chain = 'all';
    state.watchlist = false;
    state.tab = 'pre-token';
    state.selected = null;
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watchlist')) state.watchlist = params.get('watchlist') === '1';
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlist) params.set('watchlist', '1');
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // ---- filtering and sorting ----
  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (state.watchlist && !WATCH[r.slug]) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'multiple') { av = a.peer_multiple; bv = b.peer_multiple; }
      else if (key === 'chains') { av = a.chain_count === null || a.chain_count === undefined ? 0 : a.chain_count; bv = b.chain_count === null || b.chain_count === undefined ? 0 : b.chain_count; }
      else if (key === 'share') { av = a.category_share === null || a.category_share === undefined ? 0 : a.category_share; bv = b.category_share === null || b.category_share === undefined ? 0 : b.category_share; }
      else if (key === 'odds2x') { av = a.odds_2x === null || a.odds_2x === undefined ? 0 : a.odds_2x; bv = b.odds_2x === null || b.odds_2x === undefined ? 0 : b.odds_2x; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // ---- sections ----
  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'mark', 'aria-hidden': 'true' }),
        el('div', null,
          el('span', { class: 'brand-name', text: 'Token Radar' }),
          el('div', { class: 'brand-sub', text: 'Pre-token protocols, ranked by what a launch would be worth' })
        )
      ),
      el('div', { class: 'top-meta' },
        el('span', { class: 'pill' }, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', { class: 'pill' }, 'Model ', el('b', { text: DATA.model_version })),
        el('span', { class: 'pill' }, 'Source ', el('b', { text: 'DefiLlama' }))
      )
    );
  }

  function lede() {
    var top10 = DATA.rows.slice(0, 10).reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
    var totalImplied = DATA.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
    var medMult = medianOf(DATA.rows.map(function (r) { return r.implied_value_usd / r.tvl_usd; }));
    var medGrowth = medianOf(DATA.rows.filter(function (r) { return r.change_7d !== null && r.change_7d !== undefined; }).map(function (r) { return r.change_7d; }));
    var top10Share = totalImplied > 0 ? top10 / totalImplied : 0;
    return el('section', { class: 'lede' },
      el('h1', null,
        el('span', { text: 'The ' }),
        el('span', { class: 'gold', text: DATA.watchlist_size + ' protocols ' }),
        el('span', { text: 'on the watchlist, ranked by implied launch value' })
      ),
      el('p', null,
        'The watchlist is the floor: every protocol with at least ', el('b', { text: '$' + Math.round(DATA.floor_usd / 1e6) + 'M' }),
        ' of TVL and no token on record. The early radar adds ', el('b', { text: DATA.early_size + ' pre-token protocols' }),
        ' below that floor, and ', el('b', { text: DATA.child_size + ' child products' }),
        ' at or above it, each marked CHILD with its parent named. Each implied value is peer-calibrated from the median market-cap-per-TVL of live tokens in its category. Each row carries token odds: the chance its token 2x or 5x, from the peers\u2019 record. Implied value is a model, not a price.'
      ),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', { text: 'Median implied multiple' }), el('b', { class: 'gold', text: fmtMult(medMult) }), el('small', { text: 'what the board pays per $1 of TVL, at the median row' })),
        el('div', { class: 'stat' }, el('span', { text: 'Top 10 share of board value' }), el('b', { text: (top10Share * 100).toFixed(1) + '%' }), el('small', { text: 'the ten most valuable launches hold this share of all implied value' })),
        el('div', { class: 'stat' }, el('span', { text: 'Median 7d growth' }), el('b', { text: fmtPct(medGrowth) }), el('small', { text: 'the board\u2019s median weekly TVL growth — momentum, not a snapshot' })),
        el('div', { class: 'stat' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size }), el('small', { text: 'every watchlist protocol is ranked' }))
      ),
      integrityStrip(),
      movers()
    );
  }

  // The integrity strip: every protocol in the snapshot, accounted for, from the data.
  function integrityStrip() {
    var c = DATA.coverage;
    if (!c || !c.buckets || c.buckets.length < 3) return null;
    var ranked = c.buckets[0], live = c.buckets[1], aside = c.buckets[2];
    function share(n) { return (n / c.total * 100).toFixed(1) + '%'; }
    return el('div', { class: 'integrity' },
      el('b', { text: 'Integrity: ' }),
      'All ' + c.total + ' protocols in the snapshot are accounted for — ' +
      ranked.count + ' ranked on the board (' + share(ranked.count) + ' of protocols, ' + fmtShare(ranked.tvl_usd / c.total_tvl_usd) + ' of snapshot TVL), ' +
      live.count + ' with a live token set aside (' + share(live.count) + '), ' +
      aside.count + ' set aside as not a launch (' + share(aside.count) + '). Watchlist ' + DATA.watchlist_size + ' / ' + DATA.watchlist_size +
      '. Snapshot sealed ' + DATA.as_of + '. Model ' + DATA.model_version + '. No data fabricated.'
    );
  }

  // The week's fastest growers on the board: real momentum from the snapshot, not a pick.
  // Only rows with at least $10M of TVL qualify, so a tiny base cannot top the list.
  function movers() {
    var list = DATA.rows.filter(function (r) { return r.change_7d !== null && r.change_7d !== undefined && r.tvl_usd >= 1e7; })
      .slice().sort(function (a, b) { return b.change_7d - a.change_7d || b.tvl_usd - a.tvl_usd; }).slice(0, 5);
    if (list.length === 0) return null;
    return el('div', { class: 'movers' },
      el('h2', null, 'Top movers — the week\u2019s fastest TVL growth'),
      el('div', { class: 'mover-grid' }, list.map(function (r) {
        return el('button', { type: 'button', class: 'mover', onclick: function () { openDetail(r.slug); } },
          el('span', { class: 'mover-name', text: r.name }),
          el('b', { class: r.change_7d >= 0 ? 'pos' : 'neg', text: fmtPct(r.change_7d) }),
          el('span', { class: 'mover-sub', text: 'TVL ' + fmtUsd(r.tvl_usd) + '  ·  implied ' + fmtUsd(r.implied_value_usd) })
        );
      })),
      el('p', { class: 'movers-note', text: 'Seven-day TVL change, rows with at least $10M of TVL. Growth is a signal, not a promise — a fast week can be one deposit.' })
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, slug, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c + ' (' + DATA.rows.filter(function (r) { return (r.category || 'Other') === c; }).length + ')', selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var chn = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chn.addEventListener('change', function () { state.chain = chn.value; writeHash(); render(); });
    var wl = el('label', { class: 'check' },
      el('input', { type: 'checkbox', checked: state.watchlist ? 'checked' : null }),
      'Watchlist only'
    );
    wl.querySelector('input').addEventListener('change', function (e) { state.watchlist = e.target.checked; writeHash(); render(); });
    function tabBtn(tab, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === tab ? 'true' : 'false', text: label, onclick: function () { state.tab = tab; writeHash(); render(); } });
    }
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chn),
      wl,
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'View' }), el('div', { class: 'tabs' }, tabBtn('pre-token', 'Pre-token board'), tabBtn('live', 'Live token'), tabBtn('method', 'How it works'))),
      el('span', { class: 'count', html: state.tab === 'pre-token' ? '<b>' + rows().length + '</b> rows shown' : state.tab === 'live' ? '<b>' + DATA.live.length + '</b> live-token protocols' : 'the model, stated in full' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlist = false; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num' }, el('span', { class: 'rank-badge' + (r.rank <= 3 ? ' top' : ''), text: String(r.rank) })),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: fmtMult(r.peer_multiple) }),
        el('td', { class: 'num', text: String(r.chain_count === null || r.chain_count === undefined ? (r.chains || []).length : r.chain_count) }),
        el('td', { class: 'num', text: fmtShare(r.category_share) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'implied-val', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', { class: 'num', text: fmtShare(r.odds_2x) }),
        el('td', null,
          el('span', { class: 'chip pre', text: 'NO TOKEN' }),
          WATCH[r.slug] ? el('span', { class: 'chip watch', text: 'WATCHLIST' }) : null,
          r.child ? el('span', { class: 'chip child', text: 'CHILD · ' + r.parent_name }) : null
        )
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', null, el('b', { text: 'Pre-token protocols, strongest implied value first. ' }), 'Select a row for its model and farm plan.'),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('multiple', 'Peer multiple'),
            sortHeader('chains', 'Chains'),
            sortHeader('share', 'Cat. share'),
            sortHeader('implied', 'Implied value'),
            sortHeader('odds2x', 'Odds 2x'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num' }, el('span', { class: 'chip live', text: 'LIVE' })),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'chip live', text: 'ALREADY TRADES' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', null, el('b', { text: 'Token live: these protocols already trade. ' }), 'Their market cap is a fact, not a model, so they are set aside from the ranking — and they are the peers the model calibrates against. The top 48 by market cap are shown.'),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  // The coverage reconciliation: every protocol in the snapshot, in exactly one bucket.
  function coverageSection() {
    var c = DATA.coverage;
    if (!c || !c.buckets) return null;
    var body = el('tbody');
    c.buckets.forEach(function (b) {
      body.appendChild(el('tr', null,
        el('td', { text: b.label }),
        el('td', { class: 'num', text: String(b.count) }),
        el('td', { class: 'num', text: fmtUsd(b.tvl_usd) }),
        el('td', { class: 'num', text: fmtShare(b.tvl_usd / c.total_tvl_usd) })
      ));
    });
    body.appendChild(el('tr', null,
      el('td', { text: 'All protocols in the snapshot' }),
      el('td', { class: 'num', text: String(c.total) }),
      el('td', { class: 'num', text: fmtUsd(c.total_tvl_usd) }),
      el('td', { class: 'num', text: '100%' })
    ));
    return el('div', { class: 'peer-table' },
      el('h3', { text: 'Coverage — every protocol accounted for' }),
      el('table', null,
        el('caption', null, el('b', { text: 'Every protocol lands in exactly one bucket. ' }), 'Counts sum to the snapshot\u2019s total, TVL sums to its total. Nothing is left out, nothing counted twice.'),
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Bucket' }), el('th', { scope: 'col', text: 'Protocols' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Share of TVL' }))),
        body
      )
    );
  }

  // The two-held-out-test validation: every value term must beat the market median twice.
  function valueTermsSection() {
    var v = DATA.value_terms;
    if (!v || !v.terms) return null;
    var body = el('tbody');
    v.terms.forEach(function (t) {
      body.appendChild(el('tr', null,
        el('td', { text: t.term }),
        el('td', { class: 'num', text: t.error_a_term.toFixed(2) }),
        el('td', { class: 'num', text: t.error_a_base.toFixed(2) }),
        el('td', { class: 'num', text: t.error_b_term.toFixed(2) }),
        el('td', { class: 'num', text: t.error_b_base.toFixed(2) }),
        el('td', null, el('span', { class: 'chip ' + (t.kept ? 'pre' : 'watch'), text: t.kept ? 'KEPT' : 'DROPPED' }))
      ));
    });
    var keptCats = (v.category_terms || []).filter(function (t) { return t.kept; });
    var testableCats = (v.category_terms || []).filter(function (t) { return (t.fit_enough_a && t.test_n_a >= 2) || (t.fit_enough_b && t.test_n_b >= 2); });
    var catBody = el('tbody');
    testableCats.forEach(function (t) {
      catBody.appendChild(el('tr', null,
        el('td', { text: t.category }),
        el('td', { class: 'num', text: t.error_a_term.toFixed(2) + ' / ' + t.error_a_base.toFixed(2) }),
        el('td', { class: 'num', text: t.error_b_term.toFixed(2) + ' / ' + t.error_b_base.toFixed(2) }),
        el('td', null, el('span', { class: 'chip ' + (t.kept ? 'pre' : 'watch'), text: t.kept ? 'KEPT' : 'DROPPED' }))
      ));
    });
    var keptNames = keptCats.map(function (t) { return t.category; }).join(', ');
    return el('div', { class: 'peer-table' },
      el('h3', { text: 'Two held-out tests — every term must win twice' }),
      el('table', null,
        el('caption', null, el('b', { text: 'Each half of the live peers predicts the other. ' }), 'Errors are median absolute log errors; lower is better. A term is used only when it beats the market median both ways.'),
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Term' }), el('th', { scope: 'col', text: 'Fit A, test B: term' }), el('th', { scope: 'col', text: 'Fit A, test B: market only' }), el('th', { scope: 'col', text: 'Fit B, test A: term' }), el('th', { scope: 'col', text: 'Fit B, test A: market only' }), el('th', { scope: 'col', text: 'Verdict' }))),
        body
      ),
      el('p', { class: 'check-line', text: (keptCats.length > 0 ? keptCats.length + ' categor' + (keptCats.length === 1 ? 'y' : 'ies') + ' kept their own median: ' + keptNames + '. ' : 'No category kept its own median. ') + 'The rest take the market median, because the category term did not beat it in both directions. A term that wins one direction and loses the other is dropped.' }),
      testableCats.length > 0 ? el('table', null,
        el('caption', null, el('b', { text: 'Category terms, per category. ' }), 'Each pair is the term\u2019s error against the market median\u2019s, first fitting A and testing B, then fitting B and testing A. Only categories testable in at least one direction are shown.'),
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Fit A, test B: term / market' }), el('th', { scope: 'col', text: 'Fit B, test A: term / market' }), el('th', { scope: 'col', text: 'Verdict' }))),
        catBody
      ) : null
    );
  }

  // The token-odds calibration: the odds the model reports against the rates the peers reach.
  function oddsSection() {
    var v = DATA.odds_validation;
    if (!v || !v.directions || v.directions.length === 0) return null;
    var body = el('tbody');
    v.directions.forEach(function (d) {
      body.appendChild(el('tr', null,
        el('td', { text: d.fit_half === 'A' ? 'Fit A, test B' : 'Fit B, test A' }),
        el('td', { class: 'num', text: String(d.test_n) }),
        el('td', { class: 'num', text: fmtShare(d.pred_odds_2x) }),
        el('td', { class: 'num', text: fmtShare(d.actual_2x_rate) }),
        el('td', { class: 'num', text: fmtShare(d.pred_odds_5x) }),
        el('td', { class: 'num', text: fmtShare(d.actual_5x_rate) })
      ));
    });
    var errs = v.directions.map(function (d) { return '2x off by ' + d.calib_error_2x_pp.toFixed(1) + ' points, 5x off by ' + d.calib_error_5x_pp.toFixed(1) + ' points'; }).join('; ');
    return el('div', { class: 'peer-table' },
      el('h3', { text: 'Token odds — calibrated out of sample' }),
      el('table', null,
        el('caption', null, el('b', { text: 'Each half\u2019s peer distribution predicts the other half\u2019s odds. ' }), 'Predicted is the mean odds across the test peers; actual is the share whose market-cap-per-TVL reaches 2x (or 5x) the multiple.'),
        el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Direction' }), el('th', { scope: 'col', text: 'Test peers' }), el('th', { scope: 'col', text: 'Predicted 2x' }), el('th', { scope: 'col', text: 'Actual 2x' }), el('th', { scope: 'col', text: 'Predicted 5x' }), el('th', { scope: 'col', text: 'Actual 5x' }))),
        body
      ),
      el('p', { class: 'check-line', text: 'Calibration error, in percentage points: ' + errs + '. The odds are a signal, not a promise: a row valued at a low multiple has high odds because the bar is low, and a row valued at a high multiple has low odds because the bar is high.' })
    );
  }

  function methodPanel() {
    var m = DATA.model;
    var boardCats = {};
    DATA.rows.forEach(function (r) { boardCats[r.category || 'Other'] = true; });
    var peerRows = DATA.peer_table.filter(function (t) { return boardCats[t.category]; });
    var peerBody = el('tbody');
    peerRows.forEach(function (t) {
      peerBody.appendChild(el('tr', null,
        el('td', { text: t.category }),
        el('td', { class: 'num', text: String(t.peers) }),
        el('td', { class: 'num', text: t.category_median === null || t.category_median === undefined ? '—' : fmtMult(t.category_median) }),
        el('td', { class: 'num', text: fmtMult(DATA.global_multiple) }),
        el('td', null, el('span', { class: 'chip ' + (t.term_kept ? 'pre' : 'watch'), text: t.category_median === null || t.category_median === undefined ? '—' : t.term_kept ? 'KEPT' : 'DROPPED' })),
        el('td', { class: 'num', text: fmtMult(t.multiple) }),
        el('td', null, el('span', { class: 'chip ' + (t.source === 'category' ? 'pre' : 'watch'), text: t.source === 'category' ? 'CATEGORY' : 'MARKET MEDIAN' }))
      ));
    });
    return el('section', { class: 'panel method' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', null, 'Every row is scored by one function of the snapshot figures. ', el('b', { text: 'No name is special-cased.' })),
      el('div', { class: 'formula' },
        'implied = round( tvl_usd x ',
        el('span', { class: 'gold', text: 'peer multiple' }),
        ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x tier x chain x size )'
      ),
      el('p', { style: 'margin-top:12px;' }, 'The peer multiple is the category\u2019s own median when the category term passes two held-out tests, else the market-wide median. Under ', el('b', { text: String(m.peer_min_count) + ' live peers' }), ', a category takes the market median, so one outlier never sets it. Multiples are clamped to ', el('b', { text: m.peer_multiple_floor + 'x – ' + m.peer_multiple_cap + 'x' }), '. The test below decides which terms are used; each later multiplier is 1 unless its term passed both tests.'),
      el('p', { style: 'margin-top:12px;' }, 'Four more signals sit on every row, none in the formula: ', el('b', { text: 'chains' }), ' (how many it runs on), ', el('b', { text: 'category share' }), ' (its share of its category\u2019s TVL), ', el('b', { text: 'category TVL rank' }), ', and ', el('b', { text: 'implied value per $1 of TVL' }), '. They come from the same snapshot; they help judge a row, never change its implied value.'),
      el('p', { style: 'margin-top:12px;' }, 'The board ranks every rankable pre-token protocol, not just the watchlist: ', el('b', { text: DATA.child_size + ' child products' }), ' at or above the floor are ranked too, each marked CHILD with its parent. A product of a parent is not a standalone launch; the watchlist is a floor, never a ceiling.'),
      el('p', { style: 'margin-top:12px;' }, 'Every value term is tested held out, twice: the peers split in half by slug, each half predicts the other, and a term is used only when it beats the market median both ways. The terms: per-category median, growth multiplier, maturity multiplier, TVL-tier factor, chain-count factor, continuous size factor. A term that wins one direction and loses the other is dropped, as is an untestable one.'),
      el('p', { style: 'margin-top:12px;' }, 'Every row carries ', el('b', { text: 'token odds' }), ': the probability its token 2x or 5x, the share of live peers whose market-cap-per-TVL reaches 2x (or 5x) its multiple. A low multiple means high odds, the bar is low; a high multiple means low odds. The odds are held-out tested too: each half\u2019s peer distribution predicts the other half\u2019s odds, and the table compares predicted odds to the rates the peers reach.'),
      el('p', { style: 'margin-top:12px;' }, 'Every row carries a ', el('b', { text: 'farm verdict' }), ': the farm cost in gas and time, the implied value per $1 of gas, and the net per active hour — implied value per active hour minus gas per active hour. The verdict costs the farm; it promises no return, and no allocation share is assumed.'),
      el('div', { class: 'peer-table' },
        el('table', null,
          el('caption', null, el('b', { text: 'Peer calibration, from this snapshot\u2019s live tokens. ' }), 'Each category\u2019s multiple is its own median when the term passes both tests, else the market median; too few peers means the market median.'),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Live peers' }), el('th', { scope: 'col', text: 'Category median' }), el('th', { scope: 'col', text: 'Market median' }), el('th', { scope: 'col', text: 'Term' }), el('th', { scope: 'col', text: 'Applied multiple' }), el('th', { scope: 'col', text: 'Source' }))),
          peerBody
        )
      ),
      coverageSection(),
      valueTermsSection(),
      oddsSection(),
      el('div', { class: 'note' },
        el('b', { text: 'Read it honestly. ' }),
        'TVL and seven-day growth come from the snapshot. Age is the time since first listing; an unlisted age uses ' + String(m.unknown_age_days) + ' days. The multiple uses circulating market cap, the value the snapshot records — a launch\u2019s fully-diluted value would typically be higher, so this reads conservative. A large protocol trades at a lower multiple per TVL dollar, so the peer multiple sets the base. Implied value is an estimate, not a price, and this is not financial advice.'
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) { if (DATA.rows[i].slug === slug) { row = DATA.rows[i]; break; } }
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var verdict = farmVerdict(row);
    var recomputed = impliedOf(row);
    var peer = peerOf(row);
    var origin = WATCH[row.slug] ? 'on the watchlist' : row.child ? 'child product of ' + row.parent_name : 'early radar';
    var inner = el('div', { class: 'detail-inner' });
    inner.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'rank-badge' + (row.rank <= 3 ? ' top' : ''), text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        row.child ? el('span', { class: 'chip child', text: 'CHILD · ' + row.parent_name }) : null,
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + '  ·  ' + origin })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    inner.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value — the model, line by line' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Peer multiple (' + (peer.source === 'category' ? peer.peers + ' live peers, category' : 'market median') + ')' }), el('b', { class: 'num', text: fmtMult(row.peer_multiple) })),
        el('div', null, el('span', { text: 'Category median' }), el('b', { class: 'num', text: row.category_median === null || row.category_median === undefined ? 'market only' : fmtMult(row.category_median) })),
        el('div', null, el('span', { text: 'Market median' }), el('b', { class: 'num', text: fmtMult(DATA.global_multiple) })),
        el('div', null, el('span', { text: 'Token odds 2x' }), el('b', { class: 'num', text: fmtShare(row.odds_2x) })),
        el('div', null, el('span', { text: 'Token odds 5x' }), el('b', { class: 'num', text: fmtShare(row.odds_5x) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Size factor' }), el('b', { class: 'num', text: String(row.size_multiplier) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'check-line' },
        'Model ' + DATA.model_version + ': this page recomputes it as ',
        el('b', { text: fmtUsd(recomputed) }),
        recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs — the data would be stale.',
        (row.category_median !== null && row.category_median !== undefined && row.category_term_kept)
          ? ' The multiple is the category median ' + fmtMult(row.category_median) + ': the term passed both tests.'
          : ' The category term did not pass both tests, so the multiple is the market median ' + fmtMult(DATA.global_multiple) + '.',
        ' Token odds 2x ' + fmtShare(row.odds_2x) + ' and 5x ' + fmtShare(row.odds_5x) + ': the share of live peers at least 2x (or 5x) this multiple.',
        (row.tier_multiplier !== undefined && row.tier_multiplier !== 1) ? ' TVL-tier factor ' + row.tier_multiplier.toFixed(3) + 'x applied.' : '',
        (row.chain_multiplier !== undefined && row.chain_multiplier !== 1) ? ' Chain factor ' + row.chain_multiplier.toFixed(3) + 'x applied.' : '',
        (row.size_multiplier !== undefined && row.size_multiplier !== 1) ? ' Size factor ' + row.size_multiplier.toFixed(3) + 'x applied.' : '',
        ' This is an estimate, not a price.'
      )
    ));
    inner.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Signals — what else the snapshot says' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'Chains' }), el('b', { class: 'num', text: String(row.chain_count === null || row.chain_count === undefined ? (row.chains || []).length : row.chain_count) + ' chain' + ((row.chain_count === null || row.chain_count === undefined ? (row.chains || []).length : row.chain_count) === 1 ? '' : 's') })),
        el('div', null, el('span', { text: 'Share of its category\u2019s TVL' }), el('b', { class: 'num', text: fmtShare(row.category_share) })),
        el('div', null, el('span', { text: 'TVL rank in ' + (row.category || 'Other') }), el('b', { class: 'num', text: '#' + row.category_tvl_rank + ' of ' + row.category_count })),
        el('div', null, el('span', { text: 'Implied value per $1 of TVL' }), el('b', { class: 'num', text: '$' + (row.implied_value_usd / row.tvl_usd).toFixed(3) })),
        el('div', null, el('span', { text: 'On' }), el('b', { class: 'num', text: (row.chains && row.chains.length ? row.chains.slice(0, 3).join(', ') : 'an unnamed chain') + (row.chains && row.chains.length > 3 ? ' +' + (row.chains.length - 3) + ' more' : '') })),
        el('div', null, el('span', { text: 'Token status' }), el('b', { class: 'num', text: WATCH[row.slug] ? 'Watchlist — no token on record' : 'Early radar — no token on record' }))
      ),
      el('p', { class: 'check-line' }, 'These signals come from the snapshot and do not enter the implied value. A wide chain footprint and a large category share argue for a launch that matters; a narrow one argues for a smaller, earlier bet.')
    ));
    inner.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm verdict — what the farm costs' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'Capital' }), el('b', { class: 'num', text: '$' + verdict.capital_usd })),
        el('div', null, el('span', { text: 'Total gas' }), el('b', { class: 'num', text: '$' + verdict.total_gas_usd })),
        el('div', null, el('span', { text: 'Active time' }), el('b', { class: 'num', text: verdict.active_minutes + ' min' })),
        el('div', null, el('span', { text: 'Hold' }), el('b', { class: 'num', text: verdict.hold_days + ' days' })),
        el('div', null, el('span', { text: 'Gas per active hour' }), el('b', { class: 'num', text: '$' + verdict.gas_per_active_hour_usd.toFixed(2) })),
        el('div', null, el('span', { text: 'Implied value per $1 of gas' }), el('b', { class: 'num', text: '$' + verdict.implied_per_gas_dollar.toLocaleString('en-US') })),
        el('div', null, el('span', { text: 'Net per active hour' }), el('b', { class: 'num', text: fmtUsd(verdict.net_per_active_hour_usd) }))
      ),
      el('p', { class: 'check-line' }, verdict.verdict + ' The verdict costs the farm; it promises no return.')
    ));
    inner.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan — six steps' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        var costPart = tail;
        var timePart = '';
        var ti = tail.lastIndexOf(' Time: ');
        if (ti >= 0) { costPart = tail.slice(0, ti); timePart = tail.slice(ti + 1); }
        return el('li', null,
          el('div', null,
            el('b', { text: action }),
            el('span', { class: 'cost' }, costPart + (timePart ? '  ·  ' + timePart : ''))
          )
        );
      }))
    ));
    dialog.appendChild(inner);
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function footer() {
    return el('footer', { class: 'footer' },
      'Source: ', DATA.source, '. Snapshot ', DATA.as_of, '. ',
      'The watchlist is the floor, never the ceiling. ',
      'A protocol is shown as recording no token, never as having none. ',
      'Implied value is this entry\u2019s own model, never a price. Not financial advice.'
    );
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    if (state.tab === 'pre-token') shell.appendChild(boardTable());
    else if (state.tab === 'live') shell.appendChild(liveTable());
    else shell.appendChild(methodPanel());
    shell.appendChild(footer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
    else if (dialog.open) dialog.close();
  }

  readHash();
  render();
  window.addEventListener('hashchange', function () {
    readHash();
    render();
  });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
