// BotArena engine tests — run with: node tests/engine.test.mjs
// Verifies determinism, duel-rule invariants over many seeds, that every
// built-in bot only passes or bids in the valid range, league maths, and
// duel-log export/import validation with hash verification.
import assert from 'node:assert/strict';
import {
  runDuel, createOrders, validateBid, hashDuelLog,
  ORDERS_PER_DUEL, START_CAPACITY, COST_PER_UNIT,
} from '../game/src/duel-engine.js';
import { BUILT_IN_BOTS, getBotById } from '../game/src/bots.js';
import { runRoundRobinLeaderboard, compareBotVersions } from '../game/src/league.js';
import { exportDuelLogJson, parseImportedDuelLog, verifyDuelLogHash } from '../game/src/duel-log.js';

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// --- Determinism: same seed + bots = identical log and hash; new seed differs ---
const duel1 = runDuel(getBotById('marge'), getBotById('taktik-v2'), 'duel-7');
const duel2 = runDuel(getBotById('marge'), getBotById('taktik-v2'), 'duel-7');
assert.equal(JSON.stringify(duel1), JSON.stringify(duel2)); checks++;
assert.equal(duel1.hash, duel2.hash); checks++;
const duelOtherSeed = runDuel(getBotById('marge'), getBotById('taktik-v2'), 'duel-8');
assert.notEqual(duel1.hash, duelOtherSeed.hash); checks++;
assert.notDeepEqual(createOrders('duel-7'), createOrders('duel-8')); checks++;
// Zufall-fix is pseudo-random yet fully deterministic per seed.
const random1 = runDuel(getBotById('zufall-fix'), getBotById('sprint'), 'rand-1');
const random2 = runDuel(getBotById('zufall-fix'), getBotById('sprint'), 'rand-1');
assert.equal(random1.hash, random2.hash); checks++;

// --- Invariants over many seeds and every bot pairing ---
let duelsChecked = 0;
let ordersChecked = 0;
for (let s = 0; s < 40; s++) {
  const seed = `invariant-${s}`;
  const orders = createOrders(seed);
  assert.equal(orders.length, ORDERS_PER_DUEL); checks++;
  for (const order of orders) {
    ok(Number.isInteger(order.size) && order.size >= 1 && order.size <= 5, 'size 1-5');
    ok(Number.isInteger(order.ceiling) && order.ceiling >= 8 && order.ceiling <= 28, 'ceiling 8-28');
    assert.equal(order.cost, order.size * COST_PER_UNIT); checks++;
  }
  for (const botA of BUILT_IN_BOTS) {
    for (const botB of BUILT_IN_BOTS) {
      if (botA.id === botB.id) continue;
      const log = runDuel(botA, botB, seed);
      duelsChecked++;
      assert.equal(log.legs.length, 2); checks++;
      // Seats swapped between playings; capacity resets each playing.
      assert.deepEqual(log.legs[0].seatBotIds, [botA.id, botB.id]); checks++;
      assert.deepEqual(log.legs[1].seatBotIds, [botB.id, botA.id]); checks++;
      let legScoreSum = { [botA.id]: 0, [botB.id]: 0 };
      for (const leg of log.legs) {
        const capacity = [START_CAPACITY, START_CAPACITY];
        const score = [0, 0];
        for (const result of leg.results) {
          ordersChecked++;
          const valid = result.bids.filter((b) => b.valid);
          for (const bid of result.bids) {
            // Stored validity matches an independent re-validation.
            const capacityBefore = capacity[bid.seat - 1];
            assert.equal(bid.valid, validateBid(bid.bid, result, capacityBefore).valid); checks++;
            if (bid.valid) {
              ok(bid.bid > result.cost && bid.bid <= result.ceiling, 'valid bid in range');
              ok(capacityBefore >= result.size, 'winner had capacity');
            }
          }
          if (valid.length === 0) {
            assert.equal(result.winnerSeat, null); checks++;
            assert.equal(result.earned, 0); checks++;
          } else {
            const lowest = Math.min(...valid.map((b) => b.bid));
            const tied = valid.filter((b) => b.bid === lowest);
            const expectedSeat = tied.length > 1 ? 1 : tied[0].seat; // Seat 1 wins ties
            assert.equal(result.winnerSeat, expectedSeat); checks++;
            assert.equal(result.earned, lowest - result.cost); checks++;
            capacity[result.winnerSeat - 1] -= result.size;
            score[result.winnerSeat - 1] += result.earned;
          }
          ok(capacity[0] >= 0 && capacity[1] >= 0, 'capacity never negative');
          assert.deepEqual(result.capacityAfter, capacity); checks++;
          assert.deepEqual(result.scoreAfter, score); checks++;
        }
        assert.deepEqual(leg.legScores, score); checks++;
        legScoreSum[leg.seatBotIds[0]] += score[0];
        legScoreSum[leg.seatBotIds[1]] += score[1];
      }
      // Totals are the sum of both playings; winner/draw follows the totals.
      assert.equal(log.totals[botA.id], legScoreSum[botA.id]); checks++;
      assert.equal(log.totals[botB.id], legScoreSum[botB.id]); checks++;
      if (log.totals[botA.id] === log.totals[botB.id]) {
        ok(log.drawn && log.winnerBotId === null, 'equal totals draw');
      } else {
        ok(!log.drawn && log.totals[log.winnerBotId] > log.totals[log.winnerBotId === botA.id ? botB.id : botA.id],
          'higher total wins');
      }
      assert.equal(log.hash, hashDuelLog(log)); checks++;
    }
  }
}

// --- Every built-in bot only returns pass or a valid-range integer bid ---
for (const bot of BUILT_IN_BOTS) {
  for (let s = 0; s < 25; s++) {
    const log = runDuel(bot, getBotById('marge'), `bot-range-${s}`);
    for (const leg of log.legs) {
      for (const result of leg.results) {
        const bid = result.bids.find((b) => b.botId === bot.id);
        ok(bid.bid === null || bid.valid, `${bot.id} bid must be pass or valid, got ${bid.bid} (${bid.reason})`);
      }
    }
  }
}

// --- Leaderboard maths: 7 bots, both seat orders, 12 seeds ---
const league = runRoundRobinLeaderboard(BUILT_IN_BOTS);
assert.equal(league.duelsPlayed, 21 * 2 * 12); checks++;
for (const row of league.rows) {
  assert.equal(row.played, 6 * 2 * 12); checks++;
  assert.equal(row.won + row.drawn + row.lost, row.played); checks++;
  assert.equal(row.points, row.won * 3 + row.drawn); checks++;
  ok(Math.abs(row.averageScore - row.totalScore / row.played) < 1e-9, 'average score');
}
for (let i = 1; i < league.rows.length; i++) {
  ok(league.rows[i - 1].points >= league.rows[i].points, 'rows sorted by points');
}

// --- Version comparison: same opponents/seeds, changed orders listed ---
const comparison = compareBotVersions(
  getBotById('taktik-v1'), getBotById('taktik-v2'),
  ['sprint', 'marge', 'dichte'].map(getBotById));
assert.equal(comparison.summaryX.duels, 24); checks++;
assert.equal(comparison.summaryY.duels, 24); checks++;
ok(comparison.changedOrders.length > 0, 'v1 vs v2 changes some orders');
for (const change of comparison.changedOrders) {
  ok(change.outcomeX !== change.outcomeY || change.earnedX !== change.earnedY, 'listed order really changed');
}

// --- Duel-log export/import: round-trip, tamper detection, validation ---
const exported = exportDuelLogJson(duel1);
const imported = parseImportedDuelLog(exported);
ok(imported.ok, `exported log re-imports (${imported.errors.join('; ')})`);
assert.equal(imported.log.hash, duel1.hash); checks++;
ok(verifyDuelLogHash(imported.log), 'hash verifies');
const tampered = JSON.parse(exported);
tampered.legs[0].results[0].earned += 5;
ok(!parseImportedDuelLog(JSON.stringify(tampered)).ok, 'tampered log rejected');
ok(!parseImportedDuelLog('not json').ok, 'non-JSON rejected');
ok(!parseImportedDuelLog('{"format":"other"}').ok, 'wrong format rejected');

console.log(`BotArena engine tests: ${checks} checks passed ` +
  `(${duelsChecked} duels, ${ordersChecked} order results invariant-checked, ` +
  `leaderboard ${league.duelsPlayed} duels, comparison ${comparison.changedOrders.length} changed orders).`);
