const Transaction = require('../models/Transaction');

const TYPE_EQUIVALENTS = {
  'TRANSFER_IN': 'TRANSFER_OUT',
  'TRANSFER_OUT': 'TRANSFER_IN',
};

function typesMatch(userType, exchangeType) {
  if (!userType || !exchangeType) return false;
  // Direct match
  if (userType === exchangeType) return true;
  // Perspective flip match (TRANSFER_IN <-> TRANSFER_OUT)
  if (TYPE_EQUIVALENTS[userType] === exchangeType) return true;
  return false;
}

function timestampWithinTolerance(userTs, exchangeTs, toleranceSeconds) {
  if (!userTs || !exchangeTs) return false;
  const diffSeconds = Math.abs((new Date(userTs) - new Date(exchangeTs)) / 1000);
  return diffSeconds <= toleranceSeconds;
}

function quantityWithinTolerance(userQty, exchangeQty, tolerancePct) {
  if (userQty === null || exchangeQty === null) return false;
  if (userQty === 0 && exchangeQty === 0) return true;
  const diff = Math.abs(userQty - exchangeQty);
  const base = Math.abs(exchangeQty);
  const pctDiff = (diff / base) * 100;
  return pctDiff <= tolerancePct;
}

function buildReason(category, userTx, exchangeTx, config) {
  if (category === 'matched') {
    return `Matched on asset=${userTx.normalizedAsset}, type=${userTx.normalizedType}, within timestamp ±${config.timestampToleranceSeconds}s and quantity ±${config.quantityTolerancePct}%`;
  }

  if (category === 'conflicting') {
    const reasons = [];
    if (userTx.normalizedAsset === exchangeTx.normalizedAsset &&
        typesMatch(userTx.normalizedType, exchangeTx.normalizedType)) {

      const tsOk = timestampWithinTolerance(userTx.parsedTimestamp, exchangeTx.parsedTimestamp, config.timestampToleranceSeconds);
      const qtyOk = quantityWithinTolerance(userTx.parsedQuantity, exchangeTx.parsedQuantity, config.quantityTolerancePct);

      if (!tsOk) reasons.push(`timestamp diff exceeds ±${config.timestampToleranceSeconds}s`);
      if (!qtyOk) reasons.push(`quantity diff exceeds ±${config.quantityTolerancePct}%`);
    }
    return `Conflicting: ${reasons.join(', ')}`;
  }

  if (category === 'unmatched_user') {
    if (!userTx.isValid) return `Flagged row not matched: ${userTx.flagReasons.join(', ')}`;
    return 'No matching exchange transaction found within tolerances';
  }

  if (category === 'unmatched_exchange') {
    return 'No matching user transaction found within tolerances';
  }

  return '';
}

async function runMatching(runId, config) {
  // Fetch only valid transactions for matching
  const userTxs = await Transaction.find({ runId, source: 'user' });
  const exchangeTxs = await Transaction.find({ runId, source: 'exchange' });

  const results = [];
  const matchedExchangeIds = new Set(); // track which exchange txs got matched

  for (const userTx of userTxs) {
    // Skip invalid rows — they go straight to unmatched
    if (!userTx.isValid) {
      results.push({
        category: 'unmatched_user',
        reason: `Flagged row not matched: ${userTx.flagReasons.join(', ')}`,
        user_transaction_id: userTx.transaction_id,
        user_timestamp: userTx.timestamp,
        user_type: userTx.type,
        user_asset: userTx.asset,
        user_quantity: userTx.quantity,
        user_fee: userTx.fee,
        user_note: userTx.note,
        exchange_transaction_id: '',
        exchange_timestamp: '',
        exchange_type: '',
        exchange_asset: '',
        exchange_quantity: '',
        exchange_fee: '',
        exchange_note: '',
      });
      continue;
    }

    // Find candidates: same asset + compatible type
    const candidates = exchangeTxs.filter(exTx => {
      if (matchedExchangeIds.has(exTx._id.toString())) return false; // already matched
      if (exTx.normalizedAsset !== userTx.normalizedAsset) return false;
      if (!typesMatch(userTx.normalizedType, exTx.normalizedType)) return false;
      return true;
    });

    // Among candidates, find ones within timestamp tolerance
    const timeMatches = candidates.filter(exTx =>
      timestampWithinTolerance(userTx.parsedTimestamp, exTx.parsedTimestamp, config.timestampToleranceSeconds)
    );

    // Among time matches, find ones within quantity tolerance
    const fullMatches = timeMatches.filter(exTx =>
      quantityWithinTolerance(userTx.parsedQuantity, exTx.parsedQuantity, config.quantityTolerancePct)
    );

    if (fullMatches.length > 0) {
      // Take the closest timestamp match
      const best = fullMatches.sort((a, b) =>
        Math.abs(new Date(a.parsedTimestamp) - new Date(userTx.parsedTimestamp)) -
        Math.abs(new Date(b.parsedTimestamp) - new Date(userTx.parsedTimestamp))
      )[0];

      matchedExchangeIds.add(best._id.toString());

      results.push({
        category: 'matched',
        reason: buildReason('matched', userTx, best, config),
        user_transaction_id: userTx.transaction_id,
        user_timestamp: userTx.timestamp,
        user_type: userTx.type,
        user_asset: userTx.asset,
        user_quantity: userTx.quantity,
        user_fee: userTx.fee,
        user_note: userTx.note,
        exchange_transaction_id: best.transaction_id,
        exchange_timestamp: best.timestamp,
        exchange_type: best.type,
        exchange_asset: best.asset,
        exchange_quantity: best.quantity,
        exchange_fee: best.fee,
        exchange_note: best.note,
      });

    } else if (timeMatches.length > 0) {
      // Time matched but quantity didn't — conflicting
      const best = timeMatches[0];
      matchedExchangeIds.add(best._id.toString());

      results.push({
        category: 'conflicting',
        reason: buildReason('conflicting', userTx, best, config),
        user_transaction_id: userTx.transaction_id,
        user_timestamp: userTx.timestamp,
        user_type: userTx.type,
        user_asset: userTx.asset,
        user_quantity: userTx.quantity,
        user_fee: userTx.fee,
        user_note: userTx.note,
        exchange_transaction_id: best.transaction_id,
        exchange_timestamp: best.timestamp,
        exchange_type: best.type,
        exchange_asset: best.asset,
        exchange_quantity: best.quantity,
        exchange_fee: best.fee,
        exchange_note: best.note,
      });

    } else {
      // No match at all
      results.push({
        category: 'unmatched_user',
        reason: buildReason('unmatched_user', userTx, null, config),
        user_transaction_id: userTx.transaction_id,
        user_timestamp: userTx.timestamp,
        user_type: userTx.type,
        user_asset: userTx.asset,
        user_quantity: userTx.quantity,
        user_fee: userTx.fee,
        user_note: userTx.note,
        exchange_transaction_id: '',
        exchange_timestamp: '',
        exchange_type: '',
        exchange_asset: '',
        exchange_quantity: '',
        exchange_fee: '',
        exchange_note: '',
      });
    }
  }

  // Any exchange tx not matched = unmatched_exchange
  for (const exTx of exchangeTxs) {
    if (!matchedExchangeIds.has(exTx._id.toString())) {
      results.push({
        category: 'unmatched_exchange',
        reason: buildReason('unmatched_exchange', null, exTx, config),
        user_transaction_id: '',
        user_timestamp: '',
        user_type: '',
        user_asset: '',
        user_quantity: '',
        user_fee: '',
        user_note: '',
        exchange_transaction_id: exTx.transaction_id,
        exchange_timestamp: exTx.timestamp,
        exchange_type: exTx.type,
        exchange_asset: exTx.asset,
        exchange_quantity: exTx.quantity,
        exchange_fee: exTx.fee,
        exchange_note: exTx.note,
      });
    }
  }

  return results;
}

module.exports = { runMatching };