// Live table client. Plain ES module, no build step, no external dependencies.
// Talks to the data server (backend) over REST for the schema and SSE for the rows.

import { LineChart } from "./chart.js";
import { FilterBar } from "./filters.js";
import { PivotView } from "./pivot.js";

const MAX_ROWS = 500; // rows drawn in the rows view
const BUFFER_SIZE = 1000; // rows kept in the page; filters and the pivot work on these
const CHART_WINDOW = 120; // points shown in the chart (2 minutes at 1 row/s)
const CHART_COLUMN = "Value";

const config = window.APP_CONFIG || {};
const backendUrl = (config.backendUrl ||
  `${location.protocol}//${location.hostname}:${config.backendPort || 8001}`).replace(/\/+$/, "");

const el = {
  status: document.getElementById("status"),
  statusText: document.getElementById("status-text"),
  head: document.getElementById("table-head"),
  body: document.getElementById("table-body"),
  source: document.getElementById("stat-source"),
  count: document.getElementById("stat-count"),
  seq: document.getElementById("stat-seq"),
  interval: document.getElementById("stat-interval"),
  pause: document.getElementById("pause"),
  maxRows: document.getElementById("max-rows"),
  bufferSize: document.getElementById("buffer-size"),
  matching: document.getElementById("stat-matching"),
  filters: document.getElementById("filters"),
  tabs: document.querySelectorAll(".tabs [role=tab]"),
  rowsView: document.getElementById("rows-view"),
  pivotView: document.getElementById("pivot-view"),
  pivotControls: document.getElementById("pivot-controls"),
  pivotTable: document.getElementById("pivot-table"),
};

let columns = [];
let received = 0;
let pending = []; // rows that arrived while the display was paused
const buffer = []; // newest BUFFER_SIZE rows, oldest first
let view = "rows";
let filterBar = null;
let pivotView = null;

el.maxRows.textContent = MAX_ROWS;
el.bufferSize.textContent = BUFFER_SIZE.toLocaleString();
document.getElementById("chart-window").textContent = CHART_WINDOW;
const chart = new LineChart(document.getElementById("chart"), { windowSize: CHART_WINDOW, label: CHART_COLUMN });

function setStatus(state, text) {
  el.status.dataset.state = state;
  el.statusText.textContent = text;
}

function formatCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" && !Number.isInteger(value)) return value.toFixed(4);
  return String(value);
}

function renderHeader() {
  const labels = ["Seq", "Source row", "Time", ...columns];
  el.head.replaceChildren(...labels.map((label) => {
    const th = document.createElement("th");
    th.textContent = label;
    th.scope = "col";
    return th;
  }));
}

function buildRow(record, animate) {
  const tr = document.createElement("tr");
  if (animate) tr.className = "new";
  const cells = [
    [record.seq, "meta"],
    [record.source_row + 1, "meta"], // 1-based for humans
    [new Date(record.timestamp * 1000).toLocaleTimeString(), "meta"],
    ...columns.map((c) => [formatCell(record.values[c]), ""]),
  ];
  for (const [text, cls] of cells) {
    const td = document.createElement("td");
    td.textContent = text;
    if (cls) td.className = cls;
    tr.appendChild(td);
  }
  return tr;
}

// --- filtering, rows view and pivot view ------------------------------------------

function matching(records) {
  return filterBar ? records.filter((r) => filterBar.matches(r.values)) : records;
}

function updateMatchStat() {
  const n = filterBar && filterBar.activeCount ? matching(buffer).length : buffer.length;
  el.matching.textContent = filterBar && filterBar.activeCount
    ? `${n.toLocaleString()} of ${buffer.length.toLocaleString()}`
    : `all ${buffer.length.toLocaleString()}`;
}

function renderRowsView() {
  const rows = matching(buffer).slice(-MAX_ROWS);
  const frag = document.createDocumentFragment();
  for (let i = rows.length - 1; i >= 0; i--) frag.appendChild(buildRow(rows[i], false));
  el.body.replaceChildren(frag);
}

function refresh() {
  // Filters changed (or the view was switched): the one case that redraws a whole view.
  updateMatchStat();
  if (view === "rows") renderRowsView();
  else pivotView.rebuild(matching(buffer));
}

function setView(next) {
  view = next;
  for (const tab of el.tabs) tab.setAttribute("aria-selected", String(tab.dataset.view === view));
  el.rowsView.hidden = view !== "rows";
  el.pivotView.hidden = view !== "pivot";
  refresh();
}

function addRows(records, animate) {
  if (!records.length) return;
  chart.push(...records.slice(-CHART_WINDOW).map((r) => ({
    seq: r.seq,
    timestamp: r.timestamp,
    sourceRow: r.source_row,
    value: typeof r.values[CHART_COLUMN] === "number" ? r.values[CHART_COLUMN] : null,
  })));

  buffer.push(...records);
  const evicted = buffer.length > BUFFER_SIZE ? buffer.splice(0, buffer.length - BUFFER_SIZE) : [];
  updateMatchStat();

  const shown = matching(records);
  if (view === "pivot") {
    // Incremental: only the cells these rows (and the rows leaving the buffer) belong to change.
    pivotView.apply(shown, matching(evicted));
    return;
  }
  if (!shown.length) return;
  const frag = document.createDocumentFragment();
  // Newest first: the last record goes on top.
  for (let i = shown.length - 1; i >= 0; i--) frag.appendChild(buildRow(shown[i], animate));
  el.body.prepend(frag);
  while (el.body.rows.length > MAX_ROWS) el.body.deleteRow(-1);
}

function onRecord(record) {
  received += 1;
  el.count.textContent = received.toLocaleString();
  el.seq.textContent = record.seq;
  if (el.pause.checked) {
    pending.push(record);
    if (pending.length > BUFFER_SIZE) pending = pending.slice(-BUFFER_SIZE);
  } else {
    addRows([record], true);
  }
}

el.pause.addEventListener("change", () => {
  if (!el.pause.checked && pending.length) {
    addRows(pending, false);
    pending = [];
  }
});

for (const tab of el.tabs) tab.addEventListener("click", () => setView(tab.dataset.view));

async function loadSchema() {
  const res = await fetch(`${backendUrl}/api/table/schema`);
  if (!res.ok) throw new Error(`schema request failed: HTTP ${res.status}`);
  const schema = await res.json();
  columns = schema.columns;
  const columnTypes = schema.column_types || columns.map((name) => ({ name, type: "string", categorical: false }));
  filterBar = new FilterBar(el.filters, columnTypes, refresh);
  pivotView = new PivotView(el.pivotControls, el.pivotTable, columnTypes,
    () => pivotView.rebuild(matching(buffer)));
  el.source.textContent = `${schema.source_file} (${schema.source_rows.toLocaleString()} rows)`;
  el.interval.textContent = `${schema.interval_seconds}s`;
  renderHeader();
}

function connectStream() {
  // Start with the newest buffered rows, then live rows. On reconnect the browser sends
  // Last-Event-ID automatically and the server replays only what was missed.
  const source = new EventSource(`${backendUrl}/api/table/stream?after=0`);
  source.addEventListener("open", () => setStatus("live", `Live · ${backendUrl}`));
  source.addEventListener("row", (event) => onRecord(JSON.parse(event.data)));
  source.addEventListener("error", () => {
    setStatus(source.readyState === EventSource.CLOSED ? "error" : "connecting",
      source.readyState === EventSource.CLOSED ? "Disconnected" : "Reconnecting…");
  });
}

async function start() {
  setStatus("connecting", `Connecting to ${backendUrl}…`);
  for (let attempt = 1; ; attempt++) {
    try {
      await loadSchema();
      break;
    } catch (err) {
      console.warn(err);
      setStatus("error", `Data server unreachable at ${backendUrl} — retrying (${attempt})`);
      await new Promise((r) => setTimeout(r, Math.min(10000, 1000 * attempt)));
    }
  }
  connectStream();
}

start();
