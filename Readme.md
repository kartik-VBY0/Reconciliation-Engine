# KoinX - Transaction Reconciliation Engine

A production-grade backend system that ingests crypto transaction data from two sources (user-exported and exchange-exported), matches them using configurable tolerances, and produces a structured reconciliation report.

---

## Tech Stack

- **Runtime:** Node.js
- **Framework:** Express.js
- **Database:** MongoDB (via Mongoose)
- **CSV Parsing:** csv-parser
- **CSV Writing:** csv-writer
- **File Uploads:** Multer

---

## Project Structure

reconciliation-engine/
├── src/
│   ├── config/
│   │   └── config.js              # Tolerance config from env vars
│   ├── models/
│   │   ├── Transaction.js         # Schema for raw ingested rows
│   │   └── ReconciliationRun.js   # Schema for each run + results
│   ├── services/
│   │   ├── ingestion.js           # CSV parsing + data quality checks
│   │   ├── matcher.js             # Core matching algorithm
│   │   └── reporter.js            # CSV report generation
│   ├── routes/
│   │   └── reconcile.js           # All 4 API endpoints
│   └── app.js                     # Express + MongoDB setup
├── uploads/                       # Temporarily stores uploaded CSVs
├── reports/                       # Generated reconciliation CSVs
├── .env                           # Environment variables (not committed)
├── .gitignore
└── README.md

---

## Setup Instructions

### 1. Clone the repository

```bash
git clone https://github.com/your-username/reconciliation-engine.git
cd reconciliation-engine
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the root:

```env
PORT=3000
MONGO_URI=your_mongodb_connection_string
TIMESTAMP_TOLERANCE_SECONDS=300
QUANTITY_TOLERANCE_PCT=0.01
```

> If your MongoDB password contains special characters (e.g. `#`), URL-encode them (`#` → `%23`).

### 4. Start the server

```bash
# Development (auto-restart on changes)
npm run dev

# Production
npm start
```

---

## API Endpoints

### `POST /reconcile`
Triggers a reconciliation run.

**Request:** `multipart/form-data`

| Field | Type | Description |
|---|---|---|
| `user_file` | File | User-exported transactions CSV |
| `exchange_file` | File | Exchange-exported transactions CSV |
| `timestampToleranceSeconds` | Number (optional) | Override default tolerance (300s) |
| `quantityTolerancePct` | Number (optional) | Override default tolerance (0.01%) |

**Response:**
```json
{
  "message": "Reconciliation complete",
  "runId": "uuid-here",
  "summary": {
    "matched": 18,
    "conflicting": 2,
    "unmatched_user": 4,
    "unmatched_exchange": 3,
    "total": 27
  }
}
```

---

### `GET /report/:runId`
Returns the full reconciliation report for a run.

**Response:**
```json
{
  "runId": "uuid-here",
  "status": "completed",
  "config": { "timestampToleranceSeconds": 300, "quantityTolerancePct": 0.01 },
  "summary": { ... },
  "results": [ ... ]
}
```

---

### `GET /report/:runId/summary`
Returns just the counts for a run.

**Response:**
```json
{
  "runId": "uuid-here",
  "status": "completed",
  "summary": {
    "totalUser": 26,
    "totalExchange": 25,
    "matched": 18,
    "conflicting": 2,
    "unmatchedUser": 4,
    "unmatchedExchange": 3,
    "flaggedRows": 4
  }
}
```

---

### `GET /report/:runId/unmatched`
Returns only unmatched rows with reasons.

**Response:**
```json
{
  "runId": "uuid-here",
  "total": 7,
  "unmatched": [ ... ]
}
```

---

## Configuration

Tolerances can be set in three ways (in order of priority):

1. **Per-request** — pass as form fields on `POST /reconcile`
2. **Environment variables** — set in `.env`
3. **Defaults** — `300s` timestamp, `0.01%` quantity

| Variable | Default | Description |
|---|---|---|
| `TIMESTAMP_TOLERANCE_SECONDS` | `300` | Max seconds between matched timestamps |
| `QUANTITY_TOLERANCE_PCT` | `0.01` | Max % difference between matched quantities |

---

## Data Quality Handling

The ingestion service flags (but never silently drops) bad rows. Each flagged row is stored with a `flagReasons` array explaining the issue.

| Issue | Flag Reason |
|---|---|
| Incomplete timestamp (`2024-03-09T`) | `malformed or missing timestamp` |
| Negative quantity | `negative quantity` |
| Missing transaction type | `missing transaction type` |
| Missing timestamp entirely | `malformed or missing timestamp` |
| Duplicate transaction ID | `duplicate transaction_id: USR-001` |

Flagged rows are automatically categorized as `unmatched_user` or `unmatched_exchange` in the report.

---

## Matching Algorithm

For each user transaction:
1. If flagged (invalid) → unmatched_user
2. Find exchange candidates with same asset + compatible type
3. Filter by timestamp tolerance → timeMatches
4. Filter by quantity tolerance → fullMatches
5. fullMatches found → MATCHED (pick closest timestamp)
6. Only timeMatches found → CONFLICTING (quantity differs beyond tolerance)
7. No matches → UNMATCHED_USER

---

## Key Design Decisions

### 1. Every row is stored, including bad ones
The assignment says "do not silently drop bad rows." All rows — valid and flagged — are stored in MongoDB with a `flagReasons` array. This gives full auditability.

### 2. Asset normalization at ingestion time
Asset aliases (`bitcoin` → `BTC`) are resolved once during ingestion and stored as `normalizedAsset`. This keeps the matching logic clean and fast.

### 3. TRANSFER_IN ↔ TRANSFER_OUT perspective flip
The same transfer appears as `TRANSFER_IN` on the exchange and `TRANSFER_OUT` on the user side. The matcher handles this via a `TYPE_EQUIVALENTS` map so these correctly match.

### 4. Conflicting vs Unmatched distinction
A row is `conflicting` only when asset + type + timestamp all match but quantity exceeds tolerance. This is stricter than unmatched — it means we found the same transaction but the data disagrees on amount.

### 5. Per-run isolation via runId
Every reconciliation run gets a unique `runId`. All transactions and results are tagged with it, so multiple runs never interfere with each other and historical reports remain accessible.

### 6. Configurable tolerances without code changes
Tolerances can be overridden at the request level (form body), environment level (`.env`), or fall back to hardcoded defaults — in that priority order.

## Live Deployment

The API is live at: 
https://reconciliation-engine-j9j2.onrender.com

> Note: The server is hosted on Render's free tier and may take ~30 seconds to wake up on the first request after a period of inactivity.

### Example Requests

**Trigger a reconciliation run:**

POST- https://reconciliation-engine-j9j2.onrender.com/reconcile

**Fetch full report:**

GET- https://reconciliation-engine-j9j2.onrender.com/report/:runId

**Fetch summary:**

GET- https://reconciliation-engine-j9j2.onrender.com/report/:runId/summary

**Fetch unmatched rows:**

GET- https://reconciliation-engine-j9j2.onrender.com/report/:runId/unmatched

All endpoints can be tested using any HTTP client  (e.g. Postman, curl, Thunder Client).