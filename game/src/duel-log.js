// BotArena duel-log export / import: exportDuelLogJson(log) for download or copy,
// parseImportedDuelLog(text) validates an imported log field by field and
// verifyDuelLogHash(log) re-computes the hash so edited logs are rejected.
import { hashDuelLog, ORDERS_PER_DUEL, START_CAPACITY, COST_PER_UNIT } from './duel-engine.js';

export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

export function duelLogFileName(log) {
  return `botarena-${log.botA.id}-vs-${log.botB.id}-seed-${log.seed}-${log.hash}.json`;
}

// Download the full duel log as a JSON file (browser only; no network involved).
export function downloadDuelLog(log) {
  const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = duelLogFileName(log);
  link.click();
  URL.revokeObjectURL(url);
}

export async function copyDuelLogToClipboard(log) {
  await navigator.clipboard.writeText(exportDuelLogJson(log));
  return duelLogFileName(log);
}

// Recompute the hash from the log's own contents; true only if untouched.
export function verifyDuelLogHash(log) {
  try { return hashDuelLog(log) === log.hash; } catch { return false; }
}

// Parse + validate an imported duel log. Returns { ok, log } or { ok:false, errors }
// with one human-readable error per problem, so the developer page can list them.
export function parseImportedDuelLog(text) {
  const errors = [];
  let log;
  try { log = JSON.parse(text); } catch { return { ok: false, errors: ['Not valid JSON.'] }; }
  if (!log || typeof log !== 'object') return { ok: false, errors: ['Top level must be an object.'] };
  if (log.format !== 'botarena-duel-log/v1') errors.push(`format must be "botarena-duel-log/v1" (got ${JSON.stringify(log.format)}).`);
  if (typeof log.seed !== 'string' || log.seed.length === 0) errors.push('seed must be a non-empty string.');
  for (const key of ['botA', 'botB']) {
    if (!log[key] || typeof log[key].id !== 'string' || typeof log[key].name !== 'string') {
      errors.push(`${key} must have string id and name.`);
    }
  }
  if (!Array.isArray(log.orders) || log.orders.length !== ORDERS_PER_DUEL) {
    errors.push(`orders must be an array of exactly ${ORDERS_PER_DUEL} orders.`);
  } else {
    log.orders.forEach((order, i) => {
      if (!Number.isInteger(order.size) || order.size < 1 || order.size > 5) errors.push(`orders[${i}].size must be 1-5.`);
      if (!Number.isInteger(order.ceiling) || order.ceiling < 8 || order.ceiling > 28) errors.push(`orders[${i}].ceiling must be 8-28.`);
      if (order.cost !== order.size * COST_PER_UNIT) errors.push(`orders[${i}].cost must be ${COST_PER_UNIT} x size.`);
    });
  }
  if (!Array.isArray(log.legs) || log.legs.length !== 2) {
    errors.push('legs must contain the two playings (seats swapped).');
  } else {
    log.legs.forEach((leg, legIndex) => {
      if (!Array.isArray(leg.results) || leg.results.length !== ORDERS_PER_DUEL) {
        errors.push(`legs[${legIndex}].results must hold ${ORDERS_PER_DUEL} order results.`);
        return;
      }
      const capacity = [START_CAPACITY, START_CAPACITY];
      leg.results.forEach((result, i) => {
        if (!Array.isArray(result.bids) || result.bids.length !== 2) {
          errors.push(`legs[${legIndex}].results[${i}] must hold both bids.`);
          return;
        }
        if (result.winnerSeat !== null && result.winnerSeat !== 1 && result.winnerSeat !== 2) {
          errors.push(`legs[${legIndex}].results[${i}].winnerSeat must be 1, 2 or null.`);
        }
        if (result.winnerSeat !== null) capacity[result.winnerSeat - 1] -= result.size;
        if (capacity[0] < 0 || capacity[1] < 0) errors.push(`legs[${legIndex}] capacity goes negative at order ${i + 1}.`);
      });
    });
  }
  if (errors.length > 0) return { ok: false, errors };
  if (!verifyDuelLogHash(log)) {
    return { ok: false, errors: [`Hash mismatch: log says ${log.hash}, recomputed ${hashDuelLog(log)}. The log was edited or corrupted.`] };
  }
  return { ok: true, log, errors: [] };
}
