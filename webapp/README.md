# webapp — live CSV table (Python FastAPI, no Node.js)

Two independently runnable Python modules:

| Module     | Default port | Role |
|------------|--------------|------|
| `backend`  | 8001 | Data server. Loads a CSV file with pandas (gzip/zip/bz2/xz read transparently) and publishes one more row every second, wrapping to the first row after the last. Exposes REST + Server-Sent Events. |
| `frontend` | 8000 | Serves the web page. All JavaScript/CSS is plain static files in `frontend/static/` — no Node.js, npm, bundler or CDN. |

```
webapp/
├── backend/
│   ├── __main__.py      # python -m backend
│   ├── app.py           # FastAPI app (REST + SSE)
│   ├── csv_source.py    # CSV loader that cycles through rows
│   └── feed.py          # 1-row-per-second ticker with history buffer + subscribers
├── frontend/
│   ├── __main__.py      # python -m frontend
│   ├── app.py           # serves index.html, /config.js and /static/*
│   └── static/
│       ├── index.html
│       ├── css/style.css
│       └── js/
│           ├── app.js     # vanilla ES module: fetch + EventSource, rows view, wiring
│           ├── chart.js   # dependency-free <canvas> line chart (Value, last 120 rows)
│           ├── filters.js # per-column filters matching each column's type
│           └── pivot.js   # pivot table (group by rows × columns, aggregate a value)
├── data/sample.csv.gz   # default data: 1,000,000 rows, gzipped (~11 MB)
├── scripts/generate_data.py  # regenerates data/sample.csv.gz from ../SampleData.csv
└── tests/
```

## Setup

```bash
cd webapp
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt     # or requirements.txt for runtime only
```

## Run

From the `webapp/` directory, in two terminals:

```bash
python -m backend      # http://127.0.0.1:8001  (API docs at /docs)
python -m frontend     # http://127.0.0.1:8000  ← open this in the browser
```

Useful options (each also has an environment variable):

```bash
python -m backend --csv path/to/other.csv --interval 0.5 --port 8001   # DATA_CSV, FEED_INTERVAL, BACKEND_PORT
python -m backend --host 0.0.0.0                                        # listen on all interfaces
python -m frontend --backend-url http://data-host:8001                  # BACKEND_URL
```

By default the page talks to the data server on **the same hostname it was loaded from, port 8001**,
so it works both on `localhost` and from another machine. Set `BACKEND_URL` when the data server
lives elsewhere. The backend allows all CORS origins by default; restrict with
`CORS_ORIGINS=http://myhost:8000`. `FEED_HISTORY` (default 1000) sets how many published rows
the backend keeps for replay. `--reload` on either module enables auto-reload during development.

## Data

`data/sample.csv.gz` has 1,000,000 rows. The first 23 are the repository's `SampleData.csv`;
the rest are synthetic rows drawn to match its statistics (uniform `X`, log-normal `Y`,
`Category` frequency, and `Value` from a linear fit on X/Y/Category plus residual noise).
Regenerate it reproducibly (same seed → same bytes):

```bash
python scripts/generate_data.py --rows 1000000 --seed 42
```

At one row per second, the full file takes about 11.6 days to play before wrapping to row 1.

## Page

- **Line chart of `Value`** above the table: last 120 rows, newest on the right; hover for a
  crosshair and a tooltip with value, seq, source row and time. Pure `<canvas>`, no library.
  The chart always shows the raw feed; filters do not apply to it.
- **Filters**, one per column, chosen from the column type the backend reports
  (`column_types` in `/api/table/schema`, derived from the pandas dtypes):
  - few distinct values (≤ 20, e.g. `Category`) → checkboxes, one per value
  - integer / float → min–max range
  - text → case-insensitive "contains"

  Filters combine with AND and apply to both views. "Matching filters" shows how many of the
  rows held in the page match.
- **Rows view**: newest first, at most 500 matching rows drawn.
- **Pivot view**: pick *Rows* and optional *Columns* (integer, text or few-valued columns),
  an *Aggregate* (count, sum, mean, min, max) and its *Value* column (numeric). Row, column
  and grand totals are aggregated from the underlying rows, so mean/min/max totals are exact.
  Updates are incremental: each arriving row (and each row leaving the page buffer) changes only
  its cell, its row and column totals and the grand total, which briefly highlight; a new row or
  column key inserts just that row or column. The table is rebuilt only when you change the pivot
  settings or the filters.
- The page keeps the newest 1,000 rows; filters and the pivot work on those.
- **Pause display** freezes the chart and both views; rows that arrive meanwhile are applied on
  resume. Filters and pivot settings still work on the frozen rows.

Filtering and pivoting are written from scratch (~500 lines of JS) rather than with a grid
library: AG Grid's pivoting is in its paid Enterprise edition, the free alternatives either lack
pivoting (Tabulator) or need jQuery (PivotTable.js), and FINOS Perspective — the best free fit —
means vendoring several MB of WebAssembly for a 4-column table.

## Data server API

| Endpoint | Description |
|----------|-------------|
| `GET /api/health` | `{"status": "ok", "seq": <latest seq>}` |
| `GET /api/table/schema` | Column names and types (`column_types`: type, categorical, values, min/max), number of source rows, file name, interval |
| `GET /api/table/rows?after=N&limit=M` | Buffered rows with `seq > N` (newest `M` if given) |
| `GET /api/table/stream?after=N` | SSE stream: replays buffered rows with `seq > N`, then one `row` event per tick. Honors `Last-Event-ID`, so browser reconnects resume without gaps. |

Each published row:

```json
{"seq": 24, "source_row": 0, "timestamp": 1765350000.12,
 "values": {"X": 71, "Y": 11.32607709, "Category": 1, "Value": 73.10817778}}
```

`seq` increases forever; `source_row` is the 0-based row of the CSV and goes back to 0 after the last row.

## Tests

```bash
cd webapp && python -m pytest
```
