// BotArena app screens: Arena live duel, Replay from seed, round-robin Leaderboard,
// bot Version comparison, Developer page (bot interface + duel-log export/import).
// Every screen is driven by the real engine in duel-engine.js — no canned results.
import { runDuel, ORDERS_PER_DUEL, START_CAPACITY } from './duel-engine.js';
import { BUILT_IN_BOTS, getBotById, botDisplayName } from './bots.js';
import { runRoundRobinLeaderboard, compareBotVersions, LEADERBOARD_SEEDS, COMPARISON_SEEDS } from './league.js';
import { exportDuelLogJson, downloadDuelLog, copyDuelLogToClipboard, parseImportedDuelLog } from './duel-log.js';

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TOTAL_STEPS = ORDERS_PER_DUEL * 2; // both playings, seats swapped

// --- Shared duel-stage rendering (Arena + Replay) -------------------------------
// step = how many of the 60 orders (30 per playing) have been revealed.

function flatResults(log) {
  return [...log.legs[0].results, ...log.legs[1].results];
}

function seatOfBot(log, leg, botId) {
  return log.legs[leg - 1].seatBotIds[0] === botId ? 1 : 2;
}

function runningTotals(log, step) {
  const totals = { [log.botA.id]: 0, [log.botB.id]: 0 };
  for (const result of flatResults(log).slice(0, step)) {
    if (result.winnerBotId) totals[result.winnerBotId] += result.earned;
  }
  return totals;
}

function seedHashBanner(log) {
  return `<div class="seedhash">
    <span><span class="label">SEED&nbsp;</span><span class="value">${esc(log.seed)}</span></span>
    <span><span class="label">DUEL-LOG HASH&nbsp;</span><span class="value hash">#${esc(log.hash)}</span></span>
  </div>`;
}

function botOptions(selectedId) {
  return BUILT_IN_BOTS.map((bot) =>
    `<option value="${bot.id}"${bot.id === selectedId ? ' selected' : ''}>${esc(botDisplayName(bot))}</option>`).join('');
}

function botCard(log, botId, side, leg, step, totals) {
  const bot = getBotById(botId);
  const seat = seatOfBot(log, leg, botId);
  const result = step > 0 ? flatResults(log)[step - 1] : null;
  const bid = result ? result.bids.find((b) => b.botId === botId) : null;
  let capacity = START_CAPACITY;
  if (result && result.leg === leg) capacity = result.capacityAfter[seat - 1];
  else if (result && result.leg < leg) capacity = START_CAPACITY; // fresh playing
  const isWinner = result && result.winnerBotId === botId;
  const bidHtml = !result
    ? '<div class="bid-value">SEALED</div><div class="bid-note">hidden bid — step to reveal</div>'
    : bid.bid === null
      ? '<div class="bid-value">PASS</div><div class="bid-note">chose not to bid</div>'
      : `<div class="bid-value">${bid.bid}</div><div class="bid-note ${bid.valid ? 'good' : 'bad'}">${bid.valid
          ? (isWinner ? `wins · earns +${result.earned} (bid − cost ${result.cost})` : 'valid bid')
          : `invalid: ${esc(bid.reason)}`}</div>`;
  return `<div class="bot-card side-${side}${isWinner ? ' is-winner' : ''}">
    <span class="seat-badge${seat === 1 ? ' tie' : ''}">SEAT ${seat}${seat === 1 ? ' · WINS TIES' : ''}</span>
    <div class="bot-name">${esc(botDisplayName(bot))}</div>
    <div class="bot-tag">${esc(bot.tagline)}</div>
    <div class="big-score">${totals[botId]} <small>POINTS</small></div>
    <div class="cap-row"><span>Capacity</span>
      <div class="cap-bar"><div class="cap-fill" style="width:${(capacity / START_CAPACITY) * 100}%"></div></div>
      <span>${capacity} / ${START_CAPACITY}</span></div>
    <div class="bid-box"><div class="bid-label">BID THIS ORDER</div>${bidHtml}</div>
  </div>`;
}

function orderCard(log, step) {
  const results = flatResults(log);
  const result = step > 0 ? results[step - 1] : null;
  const order = result ?? { ...log.orders[0], leg: 1, orderIndex: 0 };
  const blocks = Array.from({ length: 5 }, (_, i) =>
    `<span class="${i < order.size ? '' : 'off'}"></span>`).join('');
  let verdict = 'Both bids are sealed. Step forward to reveal.';
  let explanation = 'Lowest valid bid wins. Equal bids go to Seat 1. Winner earns bid − cost.';
  if (result) {
    verdict = result.winnerBotId
      ? `${esc(botDisplayName(getBotById(result.winnerBotId)))} takes it <span class="earn">+${result.earned} pts</span>`
      : 'Nobody takes this order';
    explanation = result.explanation;
  }
  const legNote = order.leg === 1 ? 'Bot A starts in Seat 1' : 'seats swapped — Bot B now in Seat 1';
  return `<div class="order-card">
    <div class="order-kicker">PLAYING ${order.leg} OF 2 · ${legNote.toUpperCase()}</div>
    <div class="order-title">Delivery order ${order.orderIndex + 1} / ${ORDERS_PER_DUEL}</div>
    <div class="size-blocks" aria-label="size ${order.size} of 5">${blocks}</div>
    <div class="order-facts">
      <div class="fact"><div class="n">${order.size}</div><div class="t">SIZE (UNITS)</div></div>
      <div class="fact"><div class="n">${order.ceiling}</div><div class="t">CEILING (PTS)</div></div>
      <div class="fact"><div class="n">${order.cost}</div><div class="t">COST 3×SIZE</div></div>
    </div>
    <div class="verdict">${verdict}</div>
    <div class="explanation">${esc(explanation)}</div>
  </div>`;
}

function historyStrip(log, step, action) {
  const cells = flatResults(log).map((result, i) => {
    const cls = i >= step ? '' : result.winnerBotId === log.botA.id ? 'won-a'
      : result.winnerBotId === log.botB.id ? 'won-b' : 'nobody';
    const mark = i >= step ? '·' : result.winnerBotId === log.botA.id ? 'A'
      : result.winnerBotId === log.botB.id ? 'B' : '–';
    const sep = i === ORDERS_PER_DUEL ? '<div class="leg-sep" title="seats swap"></div>' : '';
    return `${sep}<div class="cell ${cls}${i === step - 1 ? ' current' : ''}" data-action="${action}" data-step="${i + 1}"
      title="Playing ${result.leg}, order ${result.orderIndex + 1}">${mark}</div>`;
  }).join('');
  return `<div class="history-strip">${cells}</div>`;
}

function stageHtml(log, step, action) {
  const leg = step <= ORDERS_PER_DUEL ? 1 : 2;
  const totals = runningTotals(log, step);
  const final = step >= TOTAL_STEPS;
  const finalText = log.drawn
    ? `Draw — ${log.totals[log.botA.id]} : ${log.totals[log.botB.id]}. Equal totals, no winner.`
    : `${esc(botDisplayName(getBotById(log.winnerBotId)))} wins the duel ` +
      `${log.totals[log.botA.id]} : ${log.totals[log.botB.id]} (both playings combined).`;
  return `
    ${seedHashBanner(log)}
    <div class="stage">
      ${botCard(log, log.botA.id, 'a', leg, step, totals)}
      ${orderCard(log, step)}
      ${botCard(log, log.botB.id, 'b', leg, step, totals)}
    </div>
    <div class="progress-wrap">
      <div class="progress-meta"><span>Playing 1 (A in Seat 1)</span>
        <span>Order ${Math.min(step, TOTAL_STEPS)} of ${TOTAL_STEPS} revealed</span>
        <span>Playing 2 (seats swapped)</span></div>
      <div class="progress-bar"><div class="progress-fill" style="width:${(step / TOTAL_STEPS) * 100}%"></div></div>
    </div>
    ${historyStrip(log, step, action)}
    <div class="final-banner${final ? ' show' : ''}">${finalText}</div>`;
}

// --- Arena screen -----------------------------------------------------------------

const arena = { aId: 'sprint', bId: 'taktik-v2', seed: 'arena-42', step: 0, playing: false, timer: null, log: null };

function renderArena() {
  arena.log = runDuel(getBotById(arena.aId), getBotById(arena.bId), arena.seed);
  $('#screen-arena').innerHTML = `
    <div class="controls">
      <label>Bot A<select id="arena-a">${botOptions(arena.aId)}</select></label>
      <label>Bot B<select id="arena-b">${botOptions(arena.bId)}</select></label>
      <label>Seed<input type="text" id="arena-seed" class="seed-input" value="${esc(arena.seed)}"></label>
      <button class="btn primary" id="arena-new">New duel</button>
      <span class="spacer"></span>
      <span class="step-readout">step ${arena.step} / ${TOTAL_STEPS}</span>
    </div>
    <div id="arena-stage">${stageHtml(arena.log, arena.step, 'arena-jump')}</div>
    <div class="transport">
      <button class="btn" id="arena-restart">⏮ Restart</button>
      <button class="btn" id="arena-back" ${arena.step === 0 ? 'disabled' : ''}>◀ Step back</button>
      <button class="btn primary" id="arena-play">${arena.playing ? '⏸ Pause' : '▶ Play'}</button>
      <button class="btn" id="arena-fwd" ${arena.step >= TOTAL_STEPS ? 'disabled' : ''}>Step forward ▶</button>
      <button class="btn" id="arena-end">End ⏭</button>
    </div>`;
  $('#arena-a').addEventListener('change', (e) => { arena.aId = e.target.value; arena.step = 0; stopArena(); renderArena(); });
  $('#arena-b').addEventListener('change', (e) => { arena.bId = e.target.value; arena.step = 0; stopArena(); renderArena(); });
  $('#arena-new').addEventListener('click', () => {
    arena.seed = $('#arena-seed').value.trim() || 'arena-42'; arena.step = 0; stopArena(); renderArena();
  });
  $('#arena-restart').addEventListener('click', () => { arena.step = 0; stopArena(); renderArena(); });
  $('#arena-back').addEventListener('click', () => { arena.step = Math.max(0, arena.step - 1); stopArena(); renderArena(); });
  $('#arena-fwd').addEventListener('click', () => { arena.step = Math.min(TOTAL_STEPS, arena.step + 1); renderArena(); });
  $('#arena-end').addEventListener('click', () => { arena.step = TOTAL_STEPS; stopArena(); renderArena(); });
  $('#arena-play').addEventListener('click', () => {
    if (arena.playing) { stopArena(); renderArena(); return; }
    if (arena.step >= TOTAL_STEPS) arena.step = 0;
    arena.playing = true;
    arena.timer = setInterval(() => {
      arena.step++;
      if (arena.step >= TOTAL_STEPS) stopArena();
      renderArena();
    }, 750);
    renderArena();
  });
  document.querySelectorAll('[data-action="arena-jump"]').forEach((cell) =>
    cell.addEventListener('click', () => { arena.step = Number(cell.dataset.step); stopArena(); renderArena(); }));
}

function stopArena() {
  arena.playing = false;
  if (arena.timer) { clearInterval(arena.timer); arena.timer = null; }
}

// --- Replay screen ------------------------------------------------------------------
// Reopen any finished duel from its seed (or an imported log) and step order by
// order; every order explains why it was won or lost.

const replay = { aId: 'sprint', bId: 'taktik-v2', seed: 'arena-42', step: 1, importedLog: null, log: null };

function renderReplay() {
  replay.log = replay.importedLog ?? runDuel(getBotById(replay.aId), getBotById(replay.bId), replay.seed);
  const log = replay.log;
  const result = flatResults(log)[replay.step - 1];
  const whyRows = result.bids.map((bid) => {
    const bot = getBotById(bid.botId);
    const verdict = bid.bid === null ? 'passed'
      : !bid.valid ? `invalid — ${bid.reason}`
      : result.winnerBotId === bid.botId ? `won the order, earned +${result.earned}`
      : 'valid, but beaten';
    return `<tr><td class="bot-cell">Seat ${bid.seat} · ${esc(botDisplayName(bot))}</td>
      <td>${bid.bid === null ? 'pass' : bid.bid}</td><td style="text-align:left">${esc(verdict)}</td></tr>`;
  }).join('');
  $('#screen-replay').innerHTML = `
    <div class="controls">
      <label>Bot A<select id="replay-a">${botOptions(replay.aId)}</select></label>
      <label>Bot B<select id="replay-b">${botOptions(replay.bId)}</select></label>
      <label>Seed<input type="text" id="replay-seed" class="seed-input" value="${esc(replay.seed)}"></label>
      <button class="btn primary" id="replay-load">Open replay</button>
      ${replay.importedLog ? '<span class="seat-badge tie">IMPORTED LOG</span>' : ''}
      <span class="spacer"></span>
      <span class="step-readout">order ${replay.step} / ${TOTAL_STEPS}</span>
    </div>
    ${stageHtml(log, replay.step, 'replay-jump')}
    <div class="transport">
      <button class="btn" id="replay-first">⏮ First</button>
      <button class="btn" id="replay-back" ${replay.step <= 1 ? 'disabled' : ''}>◀ Previous order</button>
      <input type="range" id="replay-slider" min="1" max="${TOTAL_STEPS}" value="${replay.step}" aria-label="replay order">
      <button class="btn primary" id="replay-fwd" ${replay.step >= TOTAL_STEPS ? 'disabled' : ''}>Next order ▶</button>
      <button class="btn" id="replay-last">Last ⏭</button>
    </div>
    <div class="panel why-panel" style="margin-top:10px">
      <h2>Why this order went the way it did</h2>
      <div class="sub">Playing ${result.leg}, order ${result.orderIndex + 1}: size ${result.size},
        ceiling ${result.ceiling}, cost ${result.cost}. ${esc(result.explanation)}</div>
      <table><tr><th class="bot-cell">Bot</th><th>Bid</th><th style="text-align:left">Outcome</th></tr>${whyRows}</table>
    </div>`;
  const reload = () => { replay.importedLog = null; replay.step = 1; renderReplay(); };
  $('#replay-a').addEventListener('change', (e) => { replay.aId = e.target.value; reload(); });
  $('#replay-b').addEventListener('change', (e) => { replay.bId = e.target.value; reload(); });
  $('#replay-load').addEventListener('click', () => {
    replay.seed = $('#replay-seed').value.trim() || 'arena-42'; reload();
  });
  $('#replay-first').addEventListener('click', () => { replay.step = 1; renderReplay(); });
  $('#replay-back').addEventListener('click', () => { replay.step = Math.max(1, replay.step - 1); renderReplay(); });
  $('#replay-fwd').addEventListener('click', () => { replay.step = Math.min(TOTAL_STEPS, replay.step + 1); renderReplay(); });
  $('#replay-last').addEventListener('click', () => { replay.step = TOTAL_STEPS; renderReplay(); });
  $('#replay-slider').addEventListener('input', (e) => { replay.step = Number(e.target.value); renderReplay(); });
  document.querySelectorAll('[data-action="replay-jump"]').forEach((cell) =>
    cell.addEventListener('click', () => { replay.step = Number(cell.dataset.step); renderReplay(); }));
}

// --- Leaderboard screen ---------------------------------------------------------------
// Round-robin of all built-in bots: each pair in both seat orders, 12 fixed seeds.

let leaderboardCache = null;
function renderLeaderboard() {
  if (!leaderboardCache) leaderboardCache = runRoundRobinLeaderboard(BUILT_IN_BOTS, LEADERBOARD_SEEDS);
  const { rows, matrix, duelsPlayed } = leaderboardCache;
  const body = rows.map((row, i) => `<tr class="${i === 0 ? 'rank-1' : ''}">
    <td>${i + 1}</td><td class="bot-cell">${esc(botDisplayName(row.bot))}</td>
    <td>${row.played}</td><td>${row.won}</td><td>${row.drawn}</td><td>${row.lost}</td>
    <td class="pts">${row.points}</td><td>${row.averageScore.toFixed(1)}</td><td>${row.totalScore}</td></tr>`).join('');
  const head = BUILT_IN_BOTS.map((bot) => `<th>${esc(bot.name)}<br>${esc(bot.version)}</th>`).join('');
  const matrixRows = BUILT_IN_BOTS.map((bot) => `<tr><td class="bot-cell">${esc(botDisplayName(bot))}</td>${
    BUILT_IN_BOTS.map((rival) => {
      if (bot.id === rival.id) return '<td class="self">—</td>';
      const cell = matrix.get(`${bot.id}|${rival.id}`);
      return `<td title="${cell.won}W ${cell.drawn}D ${cell.lost}L vs ${esc(botDisplayName(rival))}"><strong>${cell.points}</strong><br><small>${cell.won}-${cell.drawn}-${cell.lost}</small></td>`;
    }).join('')}</tr>`).join('');
  $('#screen-leaderboard').innerHTML = `<div class="league-grid">
    <div class="panel">
      <h2>Leaderboard — round-robin, all ${BUILT_IN_BOTS.length} built-in bots</h2>
      <div class="sub">Each pair meets in <strong>both seat orders</strong> on the same <strong>${LEADERBOARD_SEEDS.length} fixed seeds</strong>
        (${LEADERBOARD_SEEDS[0]} … ${LEADERBOARD_SEEDS[LEADERBOARD_SEEDS.length - 1]}) — ${duelsPlayed} duels in total,
        each duel being 30 orders played twice with seats swapped. League points: 3 win · 1 draw · 0 loss.</div>
      <table><tr><th>#</th><th class="bot-cell">Bot</th><th>Played</th><th>Won</th><th>Drawn</th><th>Lost</th>
        <th>League pts</th><th>Avg score</th><th>Total score</th></tr>${body}</table>
    </div>
    <div class="panel">
      <h2>Head-to-head matrix</h2>
      <div class="sub">League points (and W-D-L) each bot took from each rival across both seat orders.</div>
      <table class="matrix"><tr><th class="bot-cell">vs</th>${head}</tr>${matrixRows}</table>
    </div></div>`;
}

// --- Version comparison screen ----------------------------------------------------------
// Version X vs version Y against the same three opponents on the same seeds.

const compare = { xId: 'taktik-v1', yId: 'taktik-v2', opponents: ['sprint', 'marge', 'dichte'] };

function renderCompare() {
  const result = compareBotVersions(
    getBotById(compare.xId), getBotById(compare.yId),
    compare.opponents.map(getBotById), COMPARISON_SEEDS);
  const { summaryX, summaryY } = result;
  const scoreDiff = summaryY.totalScore - summaryX.totalScore;
  const diffClass = scoreDiff > 0 ? 'diff-up' : scoreDiff < 0 ? 'diff-down' : '';
  const oppRows = result.perOpponent.map((row) => `<tr>
    <td class="bot-cell">${esc(botDisplayName(row.opponent))}</td>
    <td>${row.xScore} (${row.xWon} duel wins)</td><td>${row.yScore} (${row.yWon} duel wins)</td>
    <td class="${row.yScore - row.xScore > 0 ? 'diff-up' : row.yScore - row.xScore < 0 ? 'diff-down' : ''}">
      ${row.yScore - row.xScore > 0 ? '+' : ''}${row.yScore - row.xScore}</td></tr>`).join('');
  const changedRows = result.changedOrders.slice(0, 60).map((change) => `<tr>
    <td>${esc(botDisplayName(change.opponent))}</td><td>${esc(change.seed)}</td>
    <td>playing ${change.leg} · order ${change.orderIndex + 1}</td>
    <td>${change.size} / ${change.ceiling}</td>
    <td>${change.xBid ?? 'pass'} → ${change.outcomeX}${change.earnedX ? ` (+${change.earnedX})` : ''}</td>
    <td>${change.yBid ?? 'pass'} → ${change.outcomeY}${change.earnedY ? ` (+${change.earnedY})` : ''}</td></tr>`).join('');
  $('#screen-compare').innerHTML = `
    <div class="controls">
      <label>Version X<select id="compare-x">${botOptions(compare.xId)}</select></label>
      <label>Version Y<select id="compare-y">${botOptions(compare.yId)}</select></label>
      ${compare.opponents.map((opp, i) =>
        `<label>Opponent ${i + 1}<select id="compare-opp-${i}">${botOptions(opp)}</select></label>`).join('')}
      <button class="btn primary" id="compare-run">Run comparison</button>
    </div>
    <div class="panel">
      <h2>${esc(botDisplayName(result.versionX))} vs ${esc(botDisplayName(result.versionY))} — same opponents, same seeds</h2>
      <div class="sub">Both versions face the same 3 opponents on the same ${COMPARISON_SEEDS.length} seeds
        (${COMPARISON_SEEDS[0]} … ${COMPARISON_SEEDS[COMPARISON_SEEDS.length - 1]}), same seat arrangement — every difference below is the version change.
        ${esc(result.versionX.tagline)} → ${esc(result.versionY.tagline)}</div>
      <div class="grid-2">
        <div class="version-card"><div class="vname">X · ${esc(botDisplayName(result.versionX))}</div>
          <div class="vscore">${summaryX.totalScore}</div>
          <div>${summaryX.won}W · ${summaryX.drawn}D · ${summaryX.lost}L over ${summaryX.duels} duels</div></div>
        <div class="version-card"><div class="vname">Y · ${esc(botDisplayName(result.versionY))}</div>
          <div class="vscore">${summaryY.totalScore}</div>
          <div>${summaryY.won}W · ${summaryY.drawn}D · ${summaryY.lost}L over ${summaryY.duels} duels</div></div>
      </div>
      <p style="text-align:center;font-size:21px;font-weight:900;margin:10px 0 0">
        Difference (Y − X): <span class="${diffClass}">${scoreDiff > 0 ? '+' : ''}${scoreDiff} points</span>,
        ${summaryY.won - summaryX.won > 0 ? '+' : ''}${summaryY.won - summaryX.won} duel wins</p>
      <table style="margin-top:10px"><tr><th class="bot-cell">Opponent</th><th>X score</th><th>Y score</th><th>Diff</th></tr>${oppRows}</table>
    </div>
    <div class="panel">
      <h2>Orders where the outcome changed (${result.changedOrders.length})</h2>
      <div class="sub">Every order whose winner or points earned differ between the X run and the Y run
        ${result.changedOrders.length > 60 ? '(first 60 shown)' : ''}. Outcome is from the version bot's side.</div>
      <div class="changed-list"><table>
        <tr><th>Opponent</th><th>Seed</th><th>Order</th><th>Size / ceiling</th><th>X bid → outcome</th><th>Y bid → outcome</th></tr>
        ${changedRows || '<tr><td colspan="6">No order changed — the versions behaved identically here.</td></tr>'}
      </table></div>
    </div>`;
  $('#compare-x').addEventListener('change', (e) => { compare.xId = e.target.value; renderCompare(); });
  $('#compare-y').addEventListener('change', (e) => { compare.yId = e.target.value; renderCompare(); });
  compare.opponents.forEach((_, i) =>
    $(`#compare-opp-${i}`).addEventListener('change', (e) => { compare.opponents[i] = e.target.value; renderCompare(); }));
  $('#compare-run').addEventListener('click', renderCompare);
}

// --- Developer screen ---------------------------------------------------------------------
// Bot interface documentation + JSON export (download/copy) and import
// (file/paste) of a full duel log, with validation and hash verification.

const BOT_INTERFACE_SAMPLE = `// A bot is a plain object with a bid(state) function.
// Return an integer bid, or null to pass. You only see your own state.
export const myBot = {
  id: 'my-bot', name: 'MyBot', version: 'v1',
  tagline: 'What this strategy does, in one line.',
  bid(state) {
    const { order, capacityLeft, ordersLeft } = state;
    if (capacityLeft < order.size) return null;      // cannot afford it
    if (order.ceiling <= order.cost) return null;     // no legal bid exists
    // Bid 2 above cost when capacity is plentiful, 6 when it is scarce.
    const margin = capacityLeft > ordersLeft ? 2 : 6;
    const bid = order.cost + margin;
    return bid <= order.ceiling ? bid : null;
  },
};
// Then add myBot to BUILT_IN_BOTS in src/bots.js — it appears
// in the Arena, Replay, Leaderboard and Compare screens.`;

let importedCandidate = null;

function renderDeveloper() {
  const log = arena.log ?? runDuel(getBotById(arena.aId), getBotById(arena.bId), arena.seed);
  $('#screen-developer').innerHTML = `
    <div class="grid-2">
      <div class="panel">
        <h2>Bot interface</h2>
        <div class="sub">A bot is a JavaScript function receiving the visible state and
          returning a bid or pass. Deterministic: use <code>state.randomValue</code>
          (seeded) instead of Math.random() so replays match.</div>
        <pre class="code">${esc(BOT_INTERFACE_SAMPLE)}</pre>
        <table class="state-table">
          <tr><td>state.order</td><td>{ size 1-5, ceiling 8-28, cost = 3 × size }</td></tr>
          <tr><td>state.capacityLeft</td><td>your capacity left this playing (starts 24)</td></tr>
          <tr><td>state.ordersLeft</td><td>orders remaining in this playing, incl. this one</td></tr>
          <tr><td>state.seat / state.leg</td><td>1 or 2 — Seat 1 wins ties; leg 2 swaps seats</td></tr>
          <tr><td>state.score / state.seed</td><td>your running score; the duel seed string</td></tr>
          <tr><td>state.randomValue</td><td>seeded number in [0,1), identical on replay</td></tr>
          <tr><td>return</td><td>integer bid (above cost, ≤ ceiling) or null = pass</td></tr>
        </table>
      </div>
      <div>
        <div class="panel">
          <h2>Export duel log (JSON)</h2>
          <div class="sub">Current Arena duel: ${esc(botDisplayName(getBotById(log.botA.id)))} vs
            ${esc(botDisplayName(getBotById(log.botB.id)))}, seed <strong>${esc(log.seed)}</strong>,
            hash <strong>#${esc(log.hash)}</strong>, final ${log.totals[log.botA.id]} : ${log.totals[log.botB.id]}.
            The log holds all 30 orders, both playings, every bid and explanation.</div>
          <div class="transport" style="justify-content:flex-start">
            <button class="btn primary" id="dev-download">Download JSON</button>
            <button class="btn" id="dev-copy">Copy JSON</button>
          </div>
          <div class="status-line" id="dev-export-status"></div>
          <textarea class="log-box" id="dev-export-text" readonly>${esc(exportDuelLogJson(log).slice(0, 1200))}…</textarea>
        </div>
        <div class="panel">
          <h2>Import duel log (JSON)</h2>
          <div class="sub">Paste a log or pick the file. It is validated field by field and its
            hash is recomputed — an edited log is rejected. A valid log opens in Replay.</div>
          <textarea class="log-box" id="dev-import-text" placeholder='{"format":"botarena-duel-log/v1", …}'></textarea>
          <div class="transport" style="justify-content:flex-start">
            <button class="btn primary" id="dev-validate">Validate import</button>
            <label class="btn" for="dev-import-file">Choose file…</label>
            <input type="file" id="dev-import-file" accept=".json,application/json" hidden>
            <button class="btn" id="dev-open-replay" disabled>Open in Replay</button>
          </div>
          <div class="status-line" id="dev-import-status"></div>
        </div>
      </div>
    </div>`;
  $('#dev-download').addEventListener('click', () => {
    downloadDuelLog(log);
    $('#dev-export-status').textContent = 'Downloaded the full duel log as JSON.';
    $('#dev-export-status').className = 'status-line ok';
  });
  $('#dev-copy').addEventListener('click', async () => {
    try {
      await copyDuelLogToClipboard(log);
      $('#dev-export-status').textContent = 'Copied the full duel log JSON to the clipboard.';
      $('#dev-export-status').className = 'status-line ok';
    } catch {
      $('#dev-export-status').textContent = 'Clipboard unavailable here — use Download JSON instead.';
      $('#dev-export-status').className = 'status-line err';
    }
  });
  const validate = (text) => {
    const parsed = parseImportedDuelLog(text);
    const status = $('#dev-import-status');
    if (parsed.ok) {
      importedCandidate = parsed.log;
      status.textContent = `Valid log: ${parsed.log.botA.id} vs ${parsed.log.botB.id}, seed ${parsed.log.seed}, ` +
        `hash #${parsed.log.hash} verified.`;
      status.className = 'status-line ok';
      $('#dev-open-replay').disabled = false;
    } else {
      importedCandidate = null;
      status.textContent = `Rejected: ${parsed.errors.join(' ')}`;
      status.className = 'status-line err';
      $('#dev-open-replay').disabled = true;
    }
  };
  $('#dev-validate').addEventListener('click', () => validate($('#dev-import-text').value));
  $('#dev-import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    $('#dev-import-text').value = text;
    validate(text);
  });
  $('#dev-open-replay').addEventListener('click', () => {
    if (!importedCandidate) return;
    replay.importedLog = importedCandidate;
    replay.step = 1;
    switchTab('replay');
  });
}

// --- Tabs + deterministic screenshot states (?shot=arena|replay|leaderboard|compare) -----

const RENDERERS = {
  arena: renderArena, replay: renderReplay, leaderboard: renderLeaderboard,
  compare: renderCompare, developer: renderDeveloper,
};

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((tab) =>
    tab.classList.toggle('is-active', tab.dataset.tab === name));
  document.querySelectorAll('.screen').forEach((screen) =>
    screen.classList.toggle('is-active', screen.id === `screen-${name}`));
  RENDERERS[name]();
}

document.querySelectorAll('.tab').forEach((tab) =>
  tab.addEventListener('click', () => switchTab(tab.dataset.tab)));

function initFromQuery() {
  const params = new URLSearchParams(location.search);
  const seed = params.get('seed');
  if (seed) { arena.seed = seed; replay.seed = seed; }
  if (params.get('a')) { arena.aId = params.get('a'); replay.aId = params.get('a'); }
  if (params.get('b')) { arena.bId = params.get('b'); replay.bId = params.get('b'); }
  if (params.get('x')) compare.xId = params.get('x');
  if (params.get('y')) compare.yId = params.get('y');
  const step = Number(params.get('step'));
  const shot = params.get('shot');
  if (shot === 'arena') { arena.step = Number.isInteger(step) ? step : 41; switchTab('arena'); }
  else if (shot === 'replay') { replay.step = Number.isInteger(step) && step > 0 ? step : 14; switchTab('replay'); }
  else if (shot && RENDERERS[shot]) switchTab(shot);
  else switchTab('arena');
}

initFromQuery();
