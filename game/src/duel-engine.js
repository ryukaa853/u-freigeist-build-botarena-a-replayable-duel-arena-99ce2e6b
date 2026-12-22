// BotArena duel engine: createOrders(seed), runDuel(botA, botB, seed), hashDuelLog(log).
// Sealed-bid delivery orders, exactly as briefed: 30 orders (size 1-5, ceiling 8-28),
// each bot starts each playing with 24 capacity, cost is 3 points per capacity unit,
// a bid is valid only above cost, at most the ceiling, with enough capacity left.
// Lowest valid bid wins; equal bids go to Seat 1 (fixed seat priority, shown in the UI).
// The winner spends the capacity and earns bid - cost. No valid bid: nobody gets it.
// The same 30 orders are played twice with the seats swapped; higher total wins.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = 1; // Seat 1 wins equal bids, in both playings.

// --- Deterministic seeded RNG -------------------------------------------------
// xmur3-style string hash feeding a mulberry32 generator. Pure integer maths, so
// the same seed string yields the same stream in every browser and in Node.

export function hashSeedString(text) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return (h1 ^ h2 ^ h3 ^ h4) >>> 0;
}

export function createSeededRng(seed) {
  let state = hashSeedString(String(seed)) || 1;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A per-decision random value for pseudo-random bots: derived only from the seed,
// the bot id, the playing and the order index, so replays reproduce it exactly.
export function decisionRandom(seed, botId, leg, orderIndex) {
  const rng = createSeededRng(`${seed}|${botId}|leg${leg}|order${orderIndex}`);
  return rng();
}

// --- Orders -------------------------------------------------------------------

export function createOrders(seed) {
  const rng = createSeededRng(`orders|${seed}`);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    const size = 1 + Math.floor(rng() * 5);        // 1..5 capacity units
    const ceiling = 8 + Math.floor(rng() * 21);    // 8..28 points
    orders.push({ index: i, size, ceiling, cost: size * COST_PER_UNIT });
  }
  return orders;
}

// --- Bid validation -------------------------------------------------------------
// Returns { valid, reason } — the reason is shown verbatim on the replay screen,
// so a developer can see exactly why a bid did not count.

export function validateBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not an integer bid' };
  if (capacityLeft < order.size) return { valid: false, reason: 'not enough capacity left' };
  if (bid <= order.cost) return { valid: false, reason: `bid not above cost (${order.cost})` };
  if (bid > order.ceiling) return { valid: false, reason: `bid above ceiling (${order.ceiling})` };
  return { valid: true, reason: 'valid' };
}

// --- One playing (leg) ------------------------------------------------------------
// seat1Bot / seat2Bot are bot objects { id, name, bid(state) } from bots.js.
// Each bot only ever sees its own visible state: the order, its capacity left,
// its running score, how many orders remain, its seat, and a seeded random value.

export function runLeg(seat1Bot, seat2Bot, orders, seed, leg) {
  const seats = [
    { bot: seat1Bot, seat: 1, capacityLeft: START_CAPACITY, score: 0 },
    { bot: seat2Bot, seat: 2, capacityLeft: START_CAPACITY, score: 0 },
  ];
  const results = [];
  for (const order of orders) {
    const bids = seats.map((s) => {
      const state = {
        seed: String(seed),
        leg,
        seat: s.seat,
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index, // including this order
        order: { size: order.size, ceiling: order.ceiling, cost: order.cost },
        capacityLeft: s.capacityLeft,
        capacityStart: START_CAPACITY,
        score: s.score,
        randomValue: decisionRandom(seed, s.bot.id, leg, order.index),
      };
      let bid;
      try { bid = s.bot.bid(state); } catch { bid = null; }
      const check = validateBid(bid, order, s.capacityLeft);
      return { seat: s.seat, botId: s.bot.id, bid: bid ?? null, valid: check.valid, reason: check.reason };
    });

    const validBids = bids.filter((b) => b.valid);
    let winner = null;
    let explanation;
    if (validBids.length === 0) {
      explanation = 'No valid bid — the order goes to nobody.';
    } else if (validBids.length === 1) {
      winner = validBids[0];
      const other = bids.find((b) => b.seat !== winner.seat);
      explanation = other.bid === null
        ? `Only Seat ${winner.seat} bid (${winner.bid}); the other bot passed.`
        : `Only Seat ${winner.seat}'s bid counted; Seat ${other.seat} was invalid (${other.reason}).`;
    } else if (bids[0].bid === bids[1].bid) {
      winner = bids[TIE_PRIORITY_SEAT - 1];
      explanation = `Equal bids (${winner.bid}) — Seat ${TIE_PRIORITY_SEAT} wins ties by fixed seat priority.`;
    } else {
      winner = bids[0].bid < bids[1].bid ? bids[0] : bids[1];
      const loser = bids.find((b) => b.seat !== winner.seat);
      explanation = `Seat ${winner.seat} bid lower (${winner.bid} < ${loser.bid}) and wins the order.`;
    }

    let earned = 0;
    if (winner) {
      const seatState = seats[winner.seat - 1];
      seatState.capacityLeft -= order.size;
      earned = winner.bid - order.cost;
      seatState.score += earned;
    }
    results.push({
      leg,
      orderIndex: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bids,
      winnerSeat: winner ? winner.seat : null,
      winnerBotId: winner ? winner.botId : null,
      earned,
      capacityAfter: seats.map((s) => s.capacityLeft),
      scoreAfter: seats.map((s) => s.score),
      explanation,
    });
  }
  return {
    leg,
    seatBotIds: seats.map((s) => s.bot.id),
    results,
    legScores: seats.map((s) => s.score),
    capacityLeft: seats.map((s) => s.capacityLeft),
  };
}

// --- A full duel: same orders twice, seats swapped --------------------------------
// Leg 1: botA in Seat 1, botB in Seat 2. Leg 2: botB in Seat 1, botA in Seat 2,
// so the tie priority favours each bot in one playing. Capacity resets to 24.

export function runDuel(botA, botB, seed) {
  const orders = createOrders(seed);
  const leg1 = runLeg(botA, botB, orders, seed, 1);
  const leg2 = runLeg(botB, botA, orders, seed, 2);
  const totalA = leg1.legScores[0] + leg2.legScores[1];
  const totalB = leg1.legScores[1] + leg2.legScores[0];
  const log = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    botA: { id: botA.id, name: botA.name },
    botB: { id: botB.id, name: botB.name },
    tiePrioritySeat: TIE_PRIORITY_SEAT,
    orders,
    legs: [leg1, leg2],
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    winnerBotId: totalA === totalB ? null : totalA > totalB ? botA.id : botB.id,
    drawn: totalA === totalB,
  };
  log.hash = hashDuelLog(log);
  return log;
}

// --- Canonical log + short hash ------------------------------------------------------
// The hash covers every field that decides the duel, in a fixed key order, so the
// same seed and bots always produce the same 8-hex-digit hash — and any edit to an
// exported log is caught when it is imported again.

export function canonicalDuelLog(log) {
  const legText = (leg) => leg.results.map((r) =>
    [r.orderIndex, r.size, r.ceiling,
     r.bids.map((b) => `${b.botId}:${b.bid === null ? 'pass' : b.bid}`).join('/'),
     r.winnerBotId ?? 'nobody', r.earned,
     r.capacityAfter.join(','), r.scoreAfter.join(',')].join('|'),
  ).join(';');
  return [
    log.format, `seed=${log.seed}`, `A=${log.botA.id}`, `B=${log.botB.id}`,
    `tie=seat${log.tiePrioritySeat}`,
    `orders=${log.orders.map((o) => `${o.size}x${o.ceiling}`).join(',')}`,
    `leg1=${legText(log.legs[0])}`,
    `leg2=${legText(log.legs[1])}`,
    `totals=${log.totals[log.botA.id]}-${log.totals[log.botB.id]}`,
  ].join('\n');
}

export function hashDuelLog(log) {
  const text = canonicalDuelLog(log);
  let h = 0x811c9dc5; // FNV-1a 32-bit over the canonical text
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
