// BotArena app screens: renderArena, renderReplay, renderLeaderboard, renderCompare, renderDeveloper.
// Static, offline, no network: all duels are computed locally by engine.js from the seed.

import {
  createDuelLog, explainOrder, exportDuelLogJson, importDuelLogJson,
  runRoundRobin, compareBotVersions, DUEL_RULES,
} from './engine.js';
import { referenceBots, botByName } from './bots.js';

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const state = {
  screen: 'arena',
  botA: 'Sprint',
  botB: 'Taktik v2',
  seed: params.get('seed') || '20261226',
  cursor: 18,
  replayIndex: 11,
  compareX: 'Taktik v1',
  compareY: 'Taktik v2',
  playing: false,
  timer: null,
  imported: null,
  importStatus: '',
};
if (shot === '1') { state.screen = 'arena'; state.cursor = 47; }
if (shot === '2') { state.screen = 'replay'; state.replayIndex = 11; }
if (shot === '3') { state.screen = 'leaderboard'; }
if (shot === '4') { state.screen = 'compare'; }
if (['arena', 'replay', 'leaderboard', 'compare', 'developer'].includes(params.get('screen'))) {
  state.screen = params.get('screen');
}

const app = document.querySelector('#app');
const banner = document.querySelector('#seed-banner');
const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function currentLog() {
  return createDuelLog(botByName(state.botA), botByName(state.botB), state.seed);
}

function setBanner(seedText, hashText, note, hashLabel = 'LOG HASH') {
  banner.innerHTML = `<span class="seed-label">SEED</span><span class="seed-big">${esc(seedText)}</span>`
    + `<span class="seed-label">${esc(hashLabel)}</span><span class="seed-big hash-big">${esc(hashText)}</span>`
    + `<span class="banner-note">${esc(note)}</span>`;
}

function botOptions(selected) {
  return referenceBots.map((bot) => (
    `<option value="${esc(bot.name)}"${bot.name === selected ? ' selected' : ''}>${esc(bot.name)}</option>`)).join('');
}

function reasonBadge(record) {
  const labels = {
    'lower-bid': ['lower', 'LOWER BID'],
    'tie-seat-priority': ['tie', 'TIE → SEAT A'],
    'only-valid-bid': ['only', 'ONLY VALID'],
    'no-valid-bid': ['none', 'NO VALID BID'],
  };
  const [cls, label] = labels[record.reasonCode];
  return `<span class="badge ${cls}">${label}</span>`;
}

function bidCell(side) {
  if (side.bid === null) return '<span class="muted">pass</span>';
  return side.valid ? `<b>${side.bid}</b>` : `<span class="muted">${side.bid} ✗</span>`;
}

function ordersTable(log, leg, revealedUpTo, highlightIndex) {
  const rows = log.records.filter((r) => r.leg === leg).map((record) => {
    const globalIndex = (leg - 1) * 30 + record.index;
    const revealed = globalIndex <= revealedUpTo;
    const cls = [record.index === highlightIndex ? 'current' : '',
      revealed && record.winnerSeat === 'A' ? 'won-a' : '',
      revealed && record.winnerSeat === 'B' ? 'won-b' : '',
      revealed ? '' : 'future'].join(' ');
    if (!revealed) {
      return `<tr class="${cls}"><td>${record.index}</td><td colspan="4">— sealed order —</td>`
        + '<td colspan="6" class="muted">hidden bids not yet revealed</td></tr>';
    }
    return `<tr class="${cls}" data-replay-row="${globalIndex}">
      <td>${record.index}</td><td>${record.size}u</td><td>${record.ceiling}</td><td>${record.cost}</td>
      <td>${bidCell(record.seatA)}</td><td>${bidCell(record.seatB)}</td>
      <td class="winner">${record.winnerBot ? esc(record.winnerBot) : 'nobody'}</td>
      <td>${record.profit ? `+${record.profit}` : '—'}</td>
      <td>${record.capacityAfter.A} / ${record.capacityAfter.B}</td>
      <td>${record.scoreAfter.A}–${record.scoreAfter.B}</td>
      <td>${reasonBadge(record)}</td></tr>`;
  }).join('');
  const legSummary = log.legs[leg - 1];
  return `<table><thead><tr><th>#</th><th>Size</th><th>Ceil</th><th>Cost</th>
    <th>Bid A · ${esc(legSummary.seatA)}</th><th>Bid B · ${esc(legSummary.seatB)}</th>
    <th>Winner</th><th>Profit</th><th>Cap A/B left</th><th>Leg score</th><th>Why</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
}

function runningTotals(log, cursor) {
  const totals = { [state.botA]: 0, [state.botB]: 0 };
  for (const record of log.records.slice(0, cursor)) {
    if (record.winnerBot) totals[record.winnerBot] += record.profit;
  }
  return totals;
}

function botCard(seat, name, total, legScore, capacity, record) {
  const side = record ? (seat === 'A' ? record.seatA : record.seatB) : null;
  const won = record && record.winnerSeat === seat;
  const chip = side
    ? `<span class="bid-chip${won ? ' won' : ''}">${side.bid === null ? 'PASS' : `BID ${side.bid}`}${won ? ` · WON +${record.profit}` : ''}</span>`
    : '<span class="bid-chip">waiting…</span>';
  return `<div class="bot-card seat-${seat.toLowerCase()}">
    <div class="seat">SEAT ${seat}${seat === 'A' ? ' · LEFT · TIE PRIORITY' : ' · RIGHT'}</div>
    <div class="name">${esc(name)}</div>
    <div class="score">${total}</div>
    <div class="sub">total points · leg score ${legScore}</div>
    <div class="cap-bar"><div class="cap-fill" style="width:${(capacity / DUEL_RULES.capacityPerLeg) * 100}%"></div></div>
    <div class="cap-text">capacity ${capacity} / ${DUEL_RULES.capacityPerLeg} units left</div>
    ${chip}</div>`;
}

function duelControls(idPrefix) {
  return `<div class="controls">
    <label>BOT A (leg 1 seat A)<select id="${idPrefix}-bot-a">${botOptions(state.botA)}</select></label>
    <label>BOT B (leg 1 seat B)<select id="${idPrefix}-bot-b">${botOptions(state.botB)}</select></label>
    <label>SEED<input id="${idPrefix}-seed" value="${esc(state.seed)}"></label>
    <label>&nbsp;<button class="btn warn" id="${idPrefix}-load">Load duel from seed</button></label>
  </div>`;
}

function bindDuelControls(idPrefix, afterLoad) {
  document.querySelector(`#${idPrefix}-load`).addEventListener('click', () => {
    state.botA = document.querySelector(`#${idPrefix}-bot-a`).value;
    state.botB = document.querySelector(`#${idPrefix}-bot-b`).value;
    state.seed = document.querySelector(`#${idPrefix}-seed`).value.trim() || '42';
    afterLoad();
    render();
  });
}

function renderArena() {
  const log = currentLog();
  setBanner(log.seed, log.hash, `${state.botA} vs ${state.botB} · same seed + bots = same log, every time`);
  const cursor = Math.max(0, Math.min(60, state.cursor));
  const record = cursor > 0 ? log.records[cursor - 1] : null;
  const leg = record ? record.leg : 1;
  const legSummary = log.legs[leg - 1];
  const totals = runningTotals(log, cursor);
  const capacity = record ? record.capacityAfter : { A: 24, B: 24 };
  const legScore = record ? record.scoreAfter : { A: 0, B: 0 };
  const finished = cursor >= 60;
  app.innerHTML = `<div class="grid-arena">
    <section class="panel">
      <h2>⚔ Arena — live sealed-bid duel</h2>
      ${duelControls('arena')}
      <div class="versus">
        ${botCard('A', legSummary.seatA, totals[legSummary.seatA], legScore.A, capacity.A, record)}
        <div class="vs">VS</div>
        ${botCard('B', legSummary.seatB, totals[legSummary.seatB], legScore.B, capacity.B, record)}
      </div>
      <div class="current-order">${record
        ? `<b class="big">Leg ${record.leg} · Order ${record.index}/30</b> — size <b>${record.size} units</b>, `
          + `ceiling <b>${record.ceiling}</b>, cost <b>${record.cost}</b> (3/unit).<br>${esc(explainOrder(record))}`
        : '<b class="big">Ready.</b> Press play or step: both bots submit one hidden integer bid (or pass) per order.'}
      </div>
      ${finished ? `<div class="explain">🏆 Duel finished: <b>${esc(log.result)}</b> over 2 legs. `
        + `Leg 1 ${log.legs[0].scoreA}–${log.legs[0].scoreB}, leg 2 ${log.legs[1].scoreA}–${log.legs[1].scoreB}. `
        + 'Open Replay to step through why every order was won or lost.</div>' : ''}
      <div class="btn-row">
        <button class="btn" id="arena-reset">⏮ Reset</button>
        <button class="btn" id="arena-back" ${cursor === 0 ? 'disabled' : ''}>◀ Back</button>
        <button class="btn primary" id="arena-play">${state.playing ? '⏸ Pause' : '▶ Play'}</button>
        <button class="btn" id="arena-step" ${finished ? 'disabled' : ''}>Step ▶</button>
        <button class="btn" id="arena-end">Finish ⏭</button>
      </div>
      <div class="progress"><div style="width:${(cursor / 60) * 100}%"></div></div>
      <p class="small muted">Order ${cursor} of 60 revealed · leg ${leg} of 2${leg === 2 ? ' · seats swapped, capacity reset to 24' : ''} · ties → <b>Seat A (left)</b>.</p>
    </section>
    <section class="panel">
      <h2>Leg ${leg} orders — ${esc(legSummary.seatA)} (A) vs ${esc(legSummary.seatB)} (B)</h2>
      ${ordersTable(log, leg, cursor, record && record.leg === leg ? record.index : -1)}
    </section>
  </div>`;
  bindDuelControls('arena', () => { state.cursor = 0; stopPlaying(); });
  document.querySelector('#arena-reset').addEventListener('click', () => { stopPlaying(); state.cursor = 0; render(); });
  document.querySelector('#arena-back').addEventListener('click', () => { stopPlaying(); state.cursor = Math.max(0, cursor - 1); render(); });
  document.querySelector('#arena-step').addEventListener('click', () => { state.cursor = Math.min(60, cursor + 1); render(); });
  document.querySelector('#arena-end').addEventListener('click', () => { stopPlaying(); state.cursor = 60; render(); });
  document.querySelector('#arena-play').addEventListener('click', () => {
    if (state.playing) { stopPlaying(); render(); return; }
    if (state.cursor >= 60) state.cursor = 0;
    state.playing = true;
    state.timer = setInterval(() => {
      state.cursor += 1;
      if (state.cursor >= 60) stopPlaying();
      render();
    }, 650);
    render();
  });
}

function stopPlaying() {
  state.playing = false;
  if (state.timer) clearInterval(state.timer);
  state.timer = null;
}

function renderReplay() {
  const log = state.imported ?? currentLog();
  setBanner(log.seed, log.hash, `replay of finished duel · ${log.bots.join(' vs ')} · ${log.result}`);
  const index = Math.max(1, Math.min(60, state.replayIndex));
  const record = log.records[index - 1];
  const legSummary = log.legs[record.leg - 1];
  app.innerHTML = `<div class="grid-arena">
    <section class="panel">
      <h2>⏪ Replay — why was this order won or lost?</h2>
      ${duelControls('replay')}
      <div class="versus">
        ${botCard('A', legSummary.seatA, log.totals[legSummary.seatA], record.scoreAfter.A, record.capacityAfter.A, record)}
        <div class="vs">VS</div>
        ${botCard('B', legSummary.seatB, log.totals[legSummary.seatB], record.scoreAfter.B, record.capacityAfter.B, record)}
      </div>
      <div class="explain"><b>Leg ${record.leg} · Order ${record.index}/30</b> ${reasonBadge(record)}<br>${esc(explainOrder(record))}</div>
      <div class="btn-row">
        <button class="btn" id="replay-prev" ${index === 1 ? 'disabled' : ''}>◀ Prev order</button>
        <button class="btn primary" id="replay-next" ${index === 60 ? 'disabled' : ''}>Next order ▶</button>
        <button class="btn" id="replay-leg">Jump to leg ${record.leg === 1 ? 2 : 1}</button>
      </div>
      <label class="small muted">Step through all 60 orders (30 per leg, seats swapped in leg 2)
        <input type="range" id="replay-slider" min="1" max="60" value="${index}"></label>
      <p class="small muted">Final: <b>${esc(log.result)}</b>. Leg 1 ${log.legs[0].seatA} ${log.legs[0].scoreA}–${log.legs[0].scoreB} ${log.legs[0].seatB};
      leg 2 ${log.legs[1].seatA} ${log.legs[1].scoreA}–${log.legs[1].scoreB} ${log.legs[1].seatB}.
      Re-enter the seed above and the identical log (same hash) is rebuilt — that is the determinism check.</p>
    </section>
    <section class="panel">
      <h2>Leg ${record.leg} — click any order to inspect it</h2>
      ${ordersTable(log, record.leg, 60, record.index)}
    </section>
  </div>`;
  bindDuelControls('replay', () => { state.imported = null; state.replayIndex = 1; });
  document.querySelector('#replay-prev').addEventListener('click', () => { state.replayIndex = index - 1; render(); });
  document.querySelector('#replay-next').addEventListener('click', () => { state.replayIndex = index + 1; render(); });
  document.querySelector('#replay-leg').addEventListener('click', () => {
    state.replayIndex = record.leg === 1 ? index + 30 : index - 30; render();
  });
  document.querySelector('#replay-slider').addEventListener('input', (event) => {
    state.replayIndex = Number(event.target.value); render();
  });
  app.querySelectorAll('[data-replay-row]').forEach((row) => {
    row.addEventListener('click', () => { state.replayIndex = Number(row.dataset.replayRow); render(); });
  });
}

function renderLeaderboard() {
  const { rows, fixtures } = runRoundRobin(referenceBots, state.seed);
  setBanner(state.seed, fixtures[0].hash, `round-robin · ${fixtures.length} duels · every pair, both seat orders`);
  const standings = rows.map((row, i) => `<tr class="${i === 0 ? 'rank-1' : ''}">
    <td>${i + 1}</td><td><b>${esc(row.bot)}</b></td><td>${row.played}</td><td>${row.wins}</td>
    <td>${row.draws}</td><td>${row.losses}</td><td><b>${row.points}</b></td>
    <td>${row.averageScore.toFixed(1)}</td><td>${row.scoreFor}</td><td>${row.scoreAgainst}</td></tr>`).join('');
  const roster = referenceBots.map((bot) => `<tr><td><b>${esc(bot.name)}</b></td><td>${esc(bot.description)}</td></tr>`).join('');
  const fixtureRows = fixtures.map((f) => `<tr><td>${esc(f.x)} vs ${esc(f.y)}</td>
    <td>${f.scoreX}–${f.scoreY}</td><td>${f.winner ? esc(f.winner) : 'draw'}</td>
    <td class="muted">${esc(f.seed)}</td><td class="muted">${esc(f.hash)}</td></tr>`).join('');
  app.innerHTML = `<div class="grid-leader">
    <section class="panel">
      <h2>🏆 Leaderboard — round-robin, both seat orders</h2>
      <p class="small muted">5 built-in bots · 10 pairs × 2 seat orders = 20 duels (seed, then seed+1000 for the swapped fixture).
      League points: <b>3 per win, 1 per draw</b>. Average score = total points per duel.</p>
      <table><thead><tr><th>#</th><th>Bot</th><th>P</th><th>W</th><th>D</th><th>L</th>
        <th>League pts</th><th>Avg score</th><th>For</th><th>Against</th></tr></thead>
        <tbody>${standings}</tbody></table>
      <h3>Built-in reference bots (all deterministic)</h3>
      <table><tbody>${roster}</tbody></table>
      <div class="controls" style="margin-top:10px">
        <label>LEAGUE SEED<input id="league-seed" value="${esc(state.seed)}"></label>
        <label>&nbsp;<button class="btn warn" id="league-load">Re-run league</button></label>
      </div>
    </section>
    <section class="panel">
      <h2>All 20 fixtures</h2>
      <table><thead><tr><th>Duel (seat order)</th><th>Score</th><th>Winner</th><th>Seed</th><th>Hash</th></tr></thead>
      <tbody>${fixtureRows}</tbody></table>
    </section>
  </div>`;
  document.querySelector('#league-load').addEventListener('click', () => {
    state.seed = document.querySelector('#league-seed').value.trim() || '42';
    render();
  });
}

function compareSeeds() {
  const base = Number(state.seed);
  if (Number.isInteger(base)) return [String(base), String(base + 1), String(base + 2)];
  return [state.seed, `${state.seed}-b`, `${state.seed}-c`];
}

function renderCompare() {
  const opponents = referenceBots.filter((bot) => bot.name !== state.compareX && bot.name !== state.compareY).slice(0, 3);
  const seeds = compareSeeds();
  const result = compareBotVersions(botByName(state.compareX), botByName(state.compareY), opponents, seeds);
  setBanner(state.seed, `${result.changedOrders.length} orders`, `${result.botX} vs ${result.botY} · same 3 opponents · same seeds ${seeds.join(', ')}`, 'CHANGED');
  const perOpponent = result.perOpponent.map((row) => `<tr><td><b>${esc(row.opponent)}</b></td>
    <td>${row.scoreX}</td><td>${row.scoreY}</td>
    <td class="${row.difference >= 0 ? 'diff-pos' : 'diff-neg'}"><b>${row.difference >= 0 ? '+' : ''}${row.difference}</b></td>
    <td>${row.oppVsX}</td><td>${row.oppVsY}</td></tr>`).join('');
  const changed = result.changedOrders.slice(0, 60).map((row) => `<tr>
    <td>${esc(row.opponent)}</td><td>${esc(row.seed)}</td><td>L${row.leg} #${row.index}</td>
    <td>${row.size}u / ceil ${row.ceiling}</td>
    <td>${row.xBid ?? 'pass'} → ${esc(row.xOutcome)}${row.xProfit ? ` +${row.xProfit}` : ''}</td>
    <td>${row.yBid ?? 'pass'} → ${esc(row.yOutcome)}${row.yProfit ? ` +${row.yProfit}` : ''}</td></tr>`).join('');
  app.innerHTML = `<div class="grid-2">
    <section class="panel">
      <h2>🔬 Version comparison — identical tasks, two versions</h2>
      <div class="controls">
        <label>VERSION X<select id="compare-x">${botOptions(state.compareX)}</select></label>
        <label>VERSION Y<select id="compare-y">${botOptions(state.compareY)}</select></label>
      </div>
      <div class="versus">
        <div class="bot-card seat-a"><div class="seat">VERSION X</div><div class="name">${esc(result.botX)}</div>
          <div class="score">${result.totalX}</div><div class="sub">total vs 3 opponents × 3 seeds (9 duels)</div></div>
        <div class="vs">→</div>
        <div class="bot-card seat-b"><div class="seat">VERSION Y</div><div class="name">${esc(result.botY)}</div>
          <div class="score">${result.totalY}</div><div class="sub">same opponents, same seeds, same orders</div></div>
      </div>
      <p style="margin:12px 0 4px">Difference (Y − X):
        <span class="big-number ${result.difference >= 0 ? 'diff-pos' : 'diff-neg'}">${result.difference >= 0 ? '+' : ''}${result.difference}</span>
        <span class="muted">points over 9 duels · ${result.changedOrders.length} orders changed outcome</span></p>
      <table><thead><tr><th>Opponent</th><th>X score</th><th>Y score</th><th>Diff</th>
        <th>Opp vs X</th><th>Opp vs Y</th></tr></thead><tbody>${perOpponent}</tbody></table>
      <h3>Developer interface (full page: tab 5)</h3>
      <pre class="code">const myBot = defineBot('MyBot', 'v1', 'desc', (state) =&gt; {
  // state: size, ceiling, cost, capacityLeft, ordersLeft, seat, rng
  return state.ceiling &gt; state.cost + 4 ? state.cost + 3 : null; // bid or pass
});</pre>
      <p class="small muted">Export / import a full duel log as JSON with hash verification on the Developer tab.</p>
    </section>
    <section class="panel">
      <h2>Orders whose result changed (${result.changedOrders.length})</h2>
      <div class="scroll-box tall"><table><thead><tr><th>Opponent</th><th>Seed</th><th>Order</th>
        <th>Size / ceiling</th><th>${esc(result.botX)} bid → outcome</th><th>${esc(result.botY)} bid → outcome</th></tr></thead>
        <tbody>${changed}</tbody></table></div>
    </section>
  </div>`;
  document.querySelector('#compare-x').addEventListener('change', (e) => { state.compareX = e.target.value; render(); });
  document.querySelector('#compare-y').addEventListener('change', (e) => { state.compareY = e.target.value; render(); });
}

function renderDeveloper() {
  const log = currentLog();
  setBanner(log.seed, log.hash, 'developer page · bot interface · JSON export / import with hash check');
  app.innerHTML = `<div class="grid-2">
    <section class="panel">
      <h2>🛠 Developer — write your own bot</h2>
      <p class="small">A bot is a JavaScript function (wrapped by <code>defineBot</code> in <code>src/bots.js</code>)
      that receives only the <b>visible state</b> and returns one hidden integer bid, or <code>null</code> to pass.
      Add it to <code>referenceBots</code> and it appears in Arena, Replay, Leaderboard and Compare.</p>
      <pre class="code">import { defineBot } from './bots.js';

export const myBot = defineBot('MyBot', 'v1', 'My strategy', (state) =&gt; {
  if (state.capacityLeft &lt; state.size) return null;   // pass
  if (state.ceiling &lt;= state.cost) return null;        // no profit possible
  const bid = state.cost + 3;                          // integer, &gt; cost, &lt;= ceiling
  return Math.min(bid, state.ceiling);
});</pre>
      <table><thead><tr><th>visibleState field</th><th>Meaning</th></tr></thead><tbody>
        <tr><td><code>size / ceiling / cost</code></td><td>this order: 1–5 units, ceiling 8–28, cost = 3 × size</td></tr>
        <tr><td><code>capacityLeft</code></td><td>your remaining capacity this leg (starts at 24, resets leg 2)</td></tr>
        <tr><td><code>ordersLeft / orderIndex / leg / seat</code></td><td>position in the duel; Seat A (left) wins ties</td></tr>
        <tr><td><code>score</code></td><td>your running leg score</td></tr>
        <tr><td><code>rng()</code></td><td>seeded random stream — deterministic per seed+leg+seat</td></tr>
        <tr><td>return value</td><td>integer bid &gt; cost and ≤ ceiling, or <code>null</code> to pass</td></tr>
      </tbody></table>
      <p class="small muted">Engine API (<code>src/engine.js</code>): <code>createDuelLog(botX, botY, seed)</code>,
      <code>hashDuelLog(log)</code>, <code>explainOrder(record)</code>,
      <code>exportDuelLogJson(log)</code>, <code>importDuelLogJson(text)</code>,
      <code>runRoundRobin(bots, seed)</code>, <code>compareBotVersions(x, y, opponents, seeds)</code>.</p>
    </section>
    <section class="panel">
      <h2>JSON duel log — export / import</h2>
      <p class="small">Current duel: <b>${esc(state.botA)} vs ${esc(state.botB)}</b>, seed <b>${esc(log.seed)}</b>,
      hash <b>${esc(log.hash)}</b>, result <b>${esc(log.result)}</b> (60 order records).</p>
      <div class="btn-row">
        <button class="btn primary" id="dev-export">Export duel log JSON</button>
        <button class="btn" id="dev-download">Download .json</button>
      </div>
      <textarea class="log-box" id="dev-log" placeholder="Exported JSON appears here — or paste a duel log to import it."></textarea>
      <div class="btn-row">
        <button class="btn warn" id="dev-import">Import + verify hash</button>
        <label class="btn">Import from file<input type="file" id="dev-file" accept=".json,application/json" hidden></label>
      </div>
      <p class="status-line ${state.importStatus.startsWith('✓') ? 'ok' : state.importStatus ? 'err' : ''}">${esc(state.importStatus)}</p>
      <p class="small muted">Import recomputes the hash from the log contents and rejects the file if it does not match —
      a tampered or truncated log never silently replays. A verified import opens in the Replay tab.</p>
    </section>
  </div>`;
  const box = document.querySelector('#dev-log');
  document.querySelector('#dev-export').addEventListener('click', () => { box.value = exportDuelLogJson(log); });
  document.querySelector('#dev-download').addEventListener('click', () => {
    const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `botarena-duel-seed-${log.seed}-${log.hash}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  });
  const doImport = (text) => {
    try {
      const { log: imported, hash } = importDuelLogJson(text);
      state.imported = imported;
      state.replayIndex = 1;
      state.importStatus = `✓ Hash verified (${hash}) — opening imported duel in Replay…`;
      render();
      setTimeout(() => { state.screen = 'replay'; render(); }, 500);
    } catch (error) {
      state.importStatus = `✗ ${error.message}`;
      render();
    }
  };
  document.querySelector('#dev-import').addEventListener('click', () => doImport(box.value));
  document.querySelector('#dev-file').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (file) doImport(await file.text());
  });
}

function render() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.screen === state.screen);
  });
  if (state.screen === 'arena') renderArena();
  else if (state.screen === 'replay') renderReplay();
  else if (state.screen === 'leaderboard') renderLeaderboard();
  else if (state.screen === 'compare') renderCompare();
  else renderDeveloper();
}

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    stopPlaying();
    state.screen = tab.dataset.screen;
    render();
  });
});

render();
