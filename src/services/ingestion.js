const fs = require('fs');
const csv = require('csv-parser');
const Transaction = require('../models/Transaction');

// Asset alias map — add more as needed
const ASSET_ALIASES = {
  'bitcoin': 'BTC',
  'ethereum': 'ETH',
  'solana': 'SOL',
  'cardano': 'ADA',
};

// Type equivalence map — exchange perspective -> user perspective
const TYPE_EQUIVALENTS = {
  'TRANSFER_IN': 'TRANSFER_OUT',
  'TRANSFER_OUT': 'TRANSFER_IN',
};

function normalizeAsset(asset) {
  if (!asset) return null;
  const lower = asset.trim().toLowerCase();
  return ASSET_ALIASES[lower] || asset.trim().toUpperCase();
}

function normalizeType(type) {
  if (!type) return null;
  return type.trim().toUpperCase();
}

function parseTimestamp(ts) {
  if (!ts || typeof ts !== 'string') return null;
  const trimmed = ts.trim();
  // Must be a complete ISO string — reject partials like '2024-03-09T'
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(trimmed)) return null;
  const d = new Date(trimmed);
  return isNaN(d.getTime()) ? null : d;
}

function parseQuantity(val) {
  const num = parseFloat(val);
  return isNaN(num) ? null : num;
}

function validateAndFlag(row) {
  const flagReasons = [];

  // 1. Malformed or missing timestamp
  const parsedTimestamp = parseTimestamp(row.timestamp);
  if (!parsedTimestamp) {
    flagReasons.push('malformed or missing timestamp');
  }

  // 2. Missing type
  if (!row.type || row.type.trim() === '' || row.type === 'NaN') {
    flagReasons.push('missing transaction type');
  }

  // 3. Missing asset
  if (!row.asset || row.asset.trim() === '') {
    flagReasons.push('missing asset');
  }

  // 4. Invalid quantity
  const parsedQuantity = parseQuantity(row.quantity);
  if (parsedQuantity === null) {
    flagReasons.push('missing or non-numeric quantity');
  } else if (parsedQuantity < 0) {
    flagReasons.push('negative quantity');
  }

  return { flagReasons, parsedTimestamp, parsedQuantity };
}

function parseCSV(filePath) {
  return new Promise((resolve, reject) => {
    const rows = [];
    fs.createReadStream(filePath)
      .pipe(csv())
      .on('data', (row) => rows.push(row))
      .on('end', () => resolve(rows))
      .on('error', (err) => reject(err));
  });
}

async function ingestFile(filePath, source, runId) {
  const rows = await parseCSV(filePath);

  // Track seen transaction IDs to detect duplicates
  const seenIds = new Map();
  const docs = [];

  for (const row of rows) {
    const { flagReasons, parsedTimestamp, parsedQuantity } = validateAndFlag(row);

    // 5. Duplicate transaction_id within same source
    if (row.transaction_id) {
      if (seenIds.has(row.transaction_id)) {
        flagReasons.push(`duplicate transaction_id: ${row.transaction_id}`);
      } else {
        seenIds.set(row.transaction_id, true);
      }
    } else {
      flagReasons.push('missing transaction_id');
    }

    const isValid = flagReasons.length === 0;

    docs.push({
      runId,
      source,
      transaction_id: row.transaction_id || null,
      timestamp: row.timestamp || null,
      type: row.type || null,
      asset: row.asset || null,
      quantity: row.quantity,
      price_usd: row.price_usd,
      fee: row.fee,
      note: row.note || null,

      // Quality flags
      isValid,
      flagReasons,

      // Normalized fields
      normalizedAsset: normalizeAsset(row.asset),
      normalizedType: normalizeType(row.type),
      parsedTimestamp,
      parsedQuantity,
    });
  }

  // Bulk insert all rows (valid + flagged)
  await Transaction.insertMany(docs);

  console.log(`[${source}] Ingested ${docs.length} rows — ${docs.filter(d => !d.isValid).length} flagged`);

  return docs;
}

module.exports = { ingestFile };