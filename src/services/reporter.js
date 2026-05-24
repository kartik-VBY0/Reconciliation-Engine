const { createObjectCsvWriter } = require('csv-writer');
const path = require('path');
const fs = require('fs');

const REPORT_DIR = path.join(__dirname, '../../reports');

// Make sure reports folder exists
if (!fs.existsSync(REPORT_DIR)) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
}

async function generateReport(runId, results) {
  const reportPath = path.join(REPORT_DIR, `report_${runId}.csv`);

  const csvWriter = createObjectCsvWriter({
    path: reportPath,
    header: [
      { id: 'category',                title: 'CATEGORY' },
      { id: 'reason',                  title: 'REASON' },
      { id: 'user_transaction_id',     title: 'USER_TRANSACTION_ID' },
      { id: 'user_timestamp',          title: 'USER_TIMESTAMP' },
      { id: 'user_type',               title: 'USER_TYPE' },
      { id: 'user_asset',              title: 'USER_ASSET' },
      { id: 'user_quantity',           title: 'USER_QUANTITY' },
      { id: 'user_fee',                title: 'USER_FEE' },
      { id: 'user_note',               title: 'USER_NOTE' },
      { id: 'exchange_transaction_id', title: 'EXCHANGE_TRANSACTION_ID' },
      { id: 'exchange_timestamp',      title: 'EXCHANGE_TIMESTAMP' },
      { id: 'exchange_type',           title: 'EXCHANGE_TYPE' },
      { id: 'exchange_asset',          title: 'EXCHANGE_ASSET' },
      { id: 'exchange_quantity',       title: 'EXCHANGE_QUANTITY' },
      { id: 'exchange_fee',            title: 'EXCHANGE_FEE' },
      { id: 'exchange_note',           title: 'EXCHANGE_NOTE' },
    ],
  });

  await csvWriter.writeRecords(results);
  console.log(`[reporter] Report written to ${reportPath}`);
  return reportPath;
}

function buildSummary(results) {
  const summary = {
    matched: 0,
    conflicting: 0,
    unmatched_user: 0,
    unmatched_exchange: 0,
    total: results.length,
  };

  for (const row of results) {
    if (summary[row.category] !== undefined) {
      summary[row.category]++;
    }
  }

  return summary;
}

module.exports = { generateReport, buildSummary };