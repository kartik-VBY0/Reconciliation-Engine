const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

const defaultConfig = require('../config/config');
const { ingestFile } = require('../services/ingestion');
const { runMatching } = require('../services/matcher');
const { generateReport, buildSummary } = require('../services/reporter');
const ReconciliationRun = require('../models/ReconciliationRun');
const Transaction = require('../models/Transaction');

// --- Multer setup (accept 2 files) ---
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, '../../uploads');
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    cb(null, `${Date.now()}_${file.originalname}`);
  },
});
const upload = multer({ storage });

// -------------------------------------------------------
// POST /reconcile
// Accepts: user_file, exchange_file (multipart/form-data)
// Optional body params: timestampToleranceSeconds, quantityTolerancePct
// -------------------------------------------------------
router.post('/reconcile', upload.fields([
  { name: 'user_file', maxCount: 1 },
  { name: 'exchange_file', maxCount: 1 },
]), async (req, res) => {
  try {
    // Validate files uploaded
    if (!req.files?.user_file || !req.files?.exchange_file) {
      return res.status(400).json({ error: 'Both user_file and exchange_file are required' });
    }

    const runId = uuidv4();

    // Merge default config with any request overrides
    const config = {
      timestampToleranceSeconds: parseInt(req.body.timestampToleranceSeconds) || defaultConfig.timestampToleranceSeconds,
      quantityTolerancePct: parseFloat(req.body.quantityTolerancePct) || defaultConfig.quantityTolerancePct,
    };

    // Create the run record immediately (status: pending)
    await ReconciliationRun.create({
      runId,
      config,
      status: 'pending',
    });

    const userFilePath = req.files.user_file[0].path;
    const exchangeFilePath = req.files.exchange_file[0].path;

    // Step 1: Ingest both files
    const userDocs = await ingestFile(userFilePath, 'user', runId);
    const exchangeDocs = await ingestFile(exchangeFilePath, 'exchange', runId);

    // Step 2: Run matching
    const results = await runMatching(runId, config);

    // Step 3: Generate CSV report
    const reportPath = await generateReport(runId, results);

    // Step 4: Build summary
    const summary = buildSummary(results);

    // Step 5: Update run record
    await ReconciliationRun.findOneAndUpdate(
      { runId },
      {
        status: 'completed',
        results,
        reportPath,
        summary: {
          totalUser: userDocs.length,
          totalExchange: exchangeDocs.length,
          matched: summary.matched,
          conflicting: summary.conflicting,
          unmatchedUser: summary.unmatched_user,
          unmatchedExchange: summary.unmatched_exchange,
          flaggedRows: [...userDocs, ...exchangeDocs].filter(d => !d.isValid).length,
        },
      }
    );

    return res.status(200).json({
      message: 'Reconciliation complete',
      runId,
      summary,
    });

  } catch (err) {
    console.error('[/reconcile] Error:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------
// GET /report/:runId
// Returns full reconciliation report
// -------------------------------------------------------
router.get('/report/:runId', async (req, res) => {
  try {
    const run = await ReconciliationRun.findOne({ runId: req.params.runId });
    if (!run) return res.status(404).json({ error: 'Run not found' });

    return res.status(200).json({
      runId: run.runId,
      status: run.status,
      config: run.config,
      summary: run.summary,
      results: run.results,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------
// GET /report/:runId/summary
// Returns just the counts
// -------------------------------------------------------
router.get('/report/:runId/summary', async (req, res) => {
  try {
    const run = await ReconciliationRun.findOne(
      { runId: req.params.runId },
      'runId status config summary' // only fetch these fields
    );
    if (!run) return res.status(404).json({ error: 'Run not found' });

    return res.status(200).json({
      runId: run.runId,
      status: run.status,
      config: run.config,
      summary: run.summary,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// -------------------------------------------------------
// GET /report/:runId/unmatched
// Returns only unmatched rows with reasons
// -------------------------------------------------------
router.get('/report/:runId/unmatched', async (req, res) => {
  try {
    const run = await ReconciliationRun.findOne({ runId: req.params.runId });
    if (!run) return res.status(404).json({ error: 'Run not found' });

    const unmatched = run.results.filter(r =>
      r.category === 'unmatched_user' || r.category === 'unmatched_exchange'
    );

    return res.status(200).json({
      runId: run.runId,
      total: unmatched.length,
      unmatched,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;