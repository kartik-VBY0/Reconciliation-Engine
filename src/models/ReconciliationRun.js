const mongoose = require('mongoose');

const reconciliationRunSchema = new mongoose.Schema({
  runId: { type: String, required: true, unique: true },

  // Config used for this run
  config: {
    timestampToleranceSeconds: Number,
    quantityTolerancePct: Number,
  },

  // Summary counts
  summary: {
    totalUser: { type: Number, default: 0 },
    totalExchange: { type: Number, default: 0 },
    matched: { type: Number, default: 0 },
    conflicting: { type: Number, default: 0 },
    unmatchedUser: { type: Number, default: 0 },
    unmatchedExchange: { type: Number, default: 0 },
    flaggedRows: { type: Number, default: 0 },
  },

  // Full results stored as array of report rows
  results: [mongoose.Schema.Types.Mixed],

  reportPath: String, // path to the generated CSV file
  status: { type: String, enum: ['pending', 'completed', 'failed'], default: 'pending' },

}, { timestamps: true });

module.exports = mongoose.model('ReconciliationRun', reconciliationRunSchema);