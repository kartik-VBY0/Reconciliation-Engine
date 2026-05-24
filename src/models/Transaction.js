const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema({
  runId: { type: String, required: true, index: true },
  source: { type: String, enum: ['user', 'exchange'], required: true },

  // Original fields from CSV
  transaction_id: String,
  timestamp: String,
  type: String,
  asset: String,
  quantity: mongoose.Schema.Types.Mixed, // could be string or number in bad data
  price_usd: mongoose.Schema.Types.Mixed,
  fee: mongoose.Schema.Types.Mixed,
  note: String,

  // Data quality fields
  isValid: { type: Boolean, default: true },
  flagReasons: [String], // e.g. ['malformed timestamp', 'negative quantity']

  // Normalized fields (set during ingestion, used during matching)
  normalizedAsset: String,   // e.g. 'bitcoin' -> 'BTC'
  normalizedType: String,    // uppercased type
  parsedTimestamp: Date,     // parsed from timestamp string
  parsedQuantity: Number,
}, { timestamps: true });

module.exports = mongoose.model('Transaction', transactionSchema);