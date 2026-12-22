// BotArena bot interface + built-in reference bots.
// A bot is a plain object { id, name, tagline, bid(state) } where bid(state)
// receives ONLY the visible state and returns an integer bid, or null to pass:
//   state = { seed, leg, seat, orderIndex, ordersLeft,
//             order: { size, ceiling, cost },   // cost = 3 * size
//             capacityLeft, capacityStart, score, randomValue }
// randomValue is a seeded number in [0,1) that is identical on every replay,
// so even a "random" bot stays deterministic. A bid counts only if it is an
// integer above cost, at most the ceiling, and capacityLeft >= order.size.
// Add your own bot by copying any entry below and adding it to BUILT_IN_BOTS.

function canBid(state) {
  return state.capacityLeft >= state.order.size && state.order.ceiling > state.order.cost;
}

// Clamp a wanted margin into a legal bid, or pass when no legal bid exists.
function bidForMargin(state, margin) {
  if (!canBid(state)) return null;
  const bid = state.order.cost + Math.max(1, Math.round(margin));
  return bid <= state.order.ceiling ? bid : null;
}

// Sprint: bids the lowest legal price (cost + 1) to win volume. Earns 1 point
// per order won, but wins almost every order it can afford — until capacity runs out.
export const sprintBot = {
  id: 'sprint', name: 'Sprint', version: 'v1',
  tagline: 'Lowest legal bid (cost + 1) — wins volume, earns 1 per order.',
  bid(state) { return bidForMargin(state, 1); },
};

// Marge: bids for margin — asks for about 55% of the headroom between cost and
// ceiling. Earns well when it wins, but loses to any cheaper rival.
export const margeBot = {
  id: 'marge', name: 'Marge', version: 'v1',
  tagline: 'Bids for margin — about 55% of the headroom above cost.',
  bid(state) {
    const headroom = state.order.ceiling - state.order.cost;
    return bidForMargin(state, Math.max(2, Math.ceil(headroom * 0.55)));
  },
};

// Taktik v1: adapts to remaining capacity and orders left. Capacity-rich bots
// bid low; capacity-poor bots bid high or pass small-margin orders entirely.
export const taktikV1Bot = {
  id: 'taktik-v1', name: 'Taktik', version: 'v1',
  tagline: 'Adapts margin to capacity left vs orders left (first version).',
  bid(state) {
    if (!canBid(state)) return null;
    const headroom = state.order.ceiling - state.order.cost;
    const capacityPerOrder = state.capacityLeft / state.ordersLeft;
    if (capacityPerOrder < 0.45 && headroom < 4) return null; // save scarce capacity
    const share = capacityPerOrder > 1.1 ? 0.15 : capacityPerOrder > 0.7 ? 0.35 : 0.6;
    return bidForMargin(state, Math.max(1, Math.ceil(headroom * share)));
  },
};

// Taktik v2: the improved version used on the comparison screen. It prices by
// value density (headroom per capacity unit), refuses poor orders while capacity
// is scarce, and spends leftover capacity down hard in the final orders.
export const taktikV2Bot = {
  id: 'taktik-v2', name: 'Taktik', version: 'v2',
  tagline: 'Value-density pricing + endgame spend-down (improved version).',
  bid(state) {
    if (!canBid(state)) return null;
    const { size, ceiling, cost } = state.order;
    const headroom = ceiling - cost;
    const density = headroom / size;                       // points available per unit
    const capacityPerOrder = state.capacityLeft / state.ordersLeft;
    const endgame = state.ordersLeft <= 6;
    if (!endgame && capacityPerOrder < 0.8 && density < 1.6) return null; // wait for richer orders
    if (endgame && state.capacityLeft > state.ordersLeft * 2) return bidForMargin(state, 1);
    const share = density >= 3 ? 0.3 : density >= 2 ? 0.45 : 0.65;
    return bidForMargin(state, Math.max(1, Math.ceil(headroom * share)));
  },
};

// Dichte (density sniper): only contests orders whose headroom per capacity unit
// is rich, then bids just cheaply enough to take them. Passes everything else.
export const dichteBot = {
  id: 'dichte', name: 'Dichte', version: 'v1',
  tagline: 'Density sniper — only rich headroom-per-unit orders, bid low.',
  bid(state) {
    if (!canBid(state)) return null;
    const headroom = state.order.ceiling - state.order.cost;
    if (headroom / state.order.size < 2.2 && state.ordersLeft > 5) return null;
    return bidForMargin(state, Math.max(1, Math.ceil(headroom * 0.25)));
  },
};

// Geduld (patient): sits out the early orders unless the price is exceptional,
// then bids aggressively late when rivals have spent their capacity.
export const geduldBot = {
  id: 'geduld', name: 'Geduld', version: 'v1',
  tagline: 'Patient — passes early, strikes late with fresh capacity.',
  bid(state) {
    if (!canBid(state)) return null;
    const headroom = state.order.ceiling - state.order.cost;
    const progress = state.orderIndex / 30;
    if (progress < 0.45 && headroom / state.order.size < 3.2) return null;
    const share = progress < 0.45 ? 0.4 : progress < 0.75 ? 0.3 : 0.12;
    return bidForMargin(state, Math.max(1, Math.ceil(headroom * share)));
  },
};

// Zufall-fix: seeded pseudo-random. Margin is drawn from state.randomValue, which
// the engine derives from the duel seed — same seed, same "random" bids, every time.
export const zufallFixBot = {
  id: 'zufall-fix', name: 'Zufall-fix', version: 'v1',
  tagline: 'Seeded pseudo-random margin — deterministic for a given seed.',
  bid(state) {
    if (!canBid(state)) return null;
    if (state.randomValue < 0.1) return null; // seeded occasional pass
    const headroom = state.order.ceiling - state.order.cost;
    const margin = 1 + Math.floor(state.randomValue * headroom);
    return bidForMargin(state, margin);
  },
};

export const BUILT_IN_BOTS = [
  sprintBot, margeBot, taktikV1Bot, taktikV2Bot, dichteBot, geduldBot, zufallFixBot,
];

export function getBotById(botId) {
  return BUILT_IN_BOTS.find((bot) => bot.id === botId) ?? sprintBot;
}

export function botDisplayName(bot) {
  return `${bot.name} ${bot.version}`;
}
