// BotArena league tools: runRoundRobinLeaderboard(bots, seeds) plays every pair
// in both seat orders; compareBotVersions(x, y, opponents, seeds) runs two bot
// versions against the same opponents on the same seeds and lists changed orders.
import { runDuel } from './duel-engine.js';

export const LEADERBOARD_SEEDS = [
  'league-01', 'league-02', 'league-03', 'league-04', 'league-05', 'league-06',
  'league-07', 'league-08', 'league-09', 'league-10', 'league-11', 'league-12',
];

export const COMPARISON_SEEDS = [
  'compare-01', 'compare-02', 'compare-03', 'compare-04',
  'compare-05', 'compare-06', 'compare-07', 'compare-08',
];

// Round-robin: each pair meets in both seat orders (A-vs-B and B-vs-A) on every
// seed. League points: 3 per duel win, 1 per draw, 0 per loss. A duel already
// contains both playings with seats swapped, so this also flips who is "bot A".
export function runRoundRobinLeaderboard(bots, seeds = LEADERBOARD_SEEDS) {
  const table = new Map(bots.map((bot) => [bot.id, {
    bot, played: 0, won: 0, drawn: 0, lost: 0, points: 0, totalScore: 0, averageScore: 0,
  }]));
  const matrix = new Map(); // "aId|bId" -> { won, drawn, lost, points } from a's view
  const cell = (aId, bId) => {
    const key = `${aId}|${bId}`;
    if (!matrix.has(key)) matrix.set(key, { won: 0, drawn: 0, lost: 0, points: 0 });
    return matrix.get(key);
  };
  let duelsPlayed = 0;
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const [first, second] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
        for (const seed of seeds) {
          const log = runDuel(first, second, seed);
          duelsPlayed++;
          for (const bot of [first, second]) {
            const row = table.get(bot.id);
            const rival = bot === first ? second : first;
            const mine = cell(bot.id, rival.id);
            row.played++;
            row.totalScore += log.totals[bot.id];
            if (log.drawn) { row.drawn++; row.points += 1; mine.drawn++; mine.points += 1; }
            else if (log.winnerBotId === bot.id) { row.won++; row.points += 3; mine.won++; mine.points += 3; }
            else { row.lost++; mine.lost++; }
          }
        }
      }
    }
  }
  const rows = [...table.values()];
  for (const row of rows) row.averageScore = row.played ? row.totalScore / row.played : 0;
  rows.sort((a, b) => b.points - a.points || b.averageScore - a.averageScore || b.won - a.won);
  return { rows, matrix, seeds, duelsPlayed };
}

// Version comparison: version X and version Y each face the same three opponents
// on the same seeds (same seat arrangement), so every difference is the version.
// changedOrders lists each order whose outcome (who won it, points earned by the
// version bot) differs between the X run and the Y run.
export function compareBotVersions(versionX, versionY, opponents, seeds = COMPARISON_SEEDS) {
  const summarise = () => ({ won: 0, drawn: 0, lost: 0, totalScore: 0, duels: 0 });
  const summaryX = summarise();
  const summaryY = summarise();
  const perOpponent = [];
  const changedOrders = [];
  for (const opponent of opponents) {
    const oppRow = { opponent, xScore: 0, yScore: 0, xWon: 0, yWon: 0, drawn: 0 };
    for (const seed of seeds) {
      const logX = runDuel(versionX, opponent, seed);
      const logY = runDuel(versionY, opponent, seed);
      for (const [log, version, summary] of [[logX, versionX, summaryX], [logY, versionY, summaryY]]) {
        summary.duels++;
        summary.totalScore += log.totals[version.id];
        if (log.drawn) summary.drawn++;
        else if (log.winnerBotId === version.id) summary.won++;
        else summary.lost++;
      }
      oppRow.xScore += logX.totals[versionX.id];
      oppRow.yScore += logY.totals[versionY.id];
      if (logX.winnerBotId === versionX.id) oppRow.xWon++;
      if (logY.winnerBotId === versionY.id) oppRow.yWon++;
      if (logX.drawn && logY.drawn) oppRow.drawn++;
      for (let leg = 0; leg < 2; leg++) {
        for (let i = 0; i < logX.legs[leg].results.length; i++) {
          const rx = logX.legs[leg].results[i];
          const ry = logY.legs[leg].results[i];
          const outcomeX = rx.winnerBotId === versionX.id ? 'version' : rx.winnerBotId === opponent.id ? 'opponent' : 'nobody';
          const outcomeY = ry.winnerBotId === versionY.id ? 'version' : ry.winnerBotId === opponent.id ? 'opponent' : 'nobody';
          const earnedX = outcomeX === 'version' ? rx.earned : 0;
          const earnedY = outcomeY === 'version' ? ry.earned : 0;
          if (outcomeX !== outcomeY || earnedX !== earnedY) {
            changedOrders.push({
              opponent, seed, leg: leg + 1, orderIndex: i,
              size: rx.size, ceiling: rx.ceiling,
              xBid: rx.bids.find((b) => b.botId === versionX.id)?.bid ?? null,
              yBid: ry.bids.find((b) => b.botId === versionY.id)?.bid ?? null,
              outcomeX, outcomeY, earnedX, earnedY,
            });
          }
        }
      }
    }
    perOpponent.push(oppRow);
  }
  return { versionX, versionY, opponents, seeds, summaryX, summaryY, perOpponent, changedOrders };
}
