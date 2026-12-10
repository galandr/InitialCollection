// Live pivot table: group rows by one column (and optionally across by a second), aggregating
// a numeric column.
//
// Updates are incremental. Each arriving row (and each row leaving the page buffer) touches
// only its cell, its row total, its column total and the grand total; only those <td>s get
// new text. A new row key or column key inserts just that row or column. The table is
// rebuilt only when the user changes the pivot settings or the filters.
//
// Totals are aggregated from the underlying rows, not from the cells, so mean/min/max
// totals are exact.

export const AGGREGATES = {
  count: { label: "Count", needsValue: false },
  sum: { label: "Sum", needsValue: true },
  mean: { label: "Mean", needsValue: true },
  min: { label: "Min", needsValue: true },
  max: { label: "Max", needsValue: true },
};

const NONE = ""; // column key when there is no column grouping
const keyOf = (v) => (v === null || v === undefined ? "(blank)" : v);
const compareKeys = (a, b) =>
  typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b));

/** Insert `key` into the sorted array `keys`; returns its index. */
function insertSorted(keys, key) {
  let lo = 0, hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (compareKeys(keys[mid], key) < 0) lo = mid + 1; else hi = mid;
  }
  keys.splice(lo, 0, key);
  return lo;
}

/** Aggregator over a set of rows that supports removal. Min/max are recomputed lazily
 *  (from this aggregator's own rows) only when a removed value was the current extreme. */
class Acc {
  constructor() { this.rows = new Map(); this.n = 0; this.sum = 0; this.min = Infinity; this.max = -Infinity; this.stale = false; }
  get size() { return this.rows.size; }
  add(record, v) {
    this.rows.set(record, v);
    if (typeof v !== "number" || Number.isNaN(v)) return;
    this.n += 1; this.sum += v;
    if (!this.stale) { if (v < this.min) this.min = v; if (v > this.max) this.max = v; }
  }
  remove(record) {
    if (!this.rows.has(record)) return;
    const v = this.rows.get(record);
    this.rows.delete(record);
    if (typeof v !== "number" || Number.isNaN(v)) return;
    this.n -= 1; this.sum -= v;
    if (v <= this.min || v >= this.max) this.stale = true;
  }
  result(agg) {
    if (agg === "count") return this.rows.size;
    if (!this.n) return null;
    if (agg === "sum") return this.sum;
    if (agg === "mean") return this.sum / this.n;
    if (this.stale) {
      this.min = Infinity; this.max = -Infinity;
      for (const v of this.rows.values()) {
        if (typeof v !== "number" || Number.isNaN(v)) continue;
        if (v < this.min) this.min = v;
        if (v > this.max) this.max = v;
      }
      this.stale = false;
    }
    return agg === "min" ? this.min : this.max;
  }
}

/** The numbers behind the pivot, kept up to date one row at a time. */
export class PivotModel {
  constructor({ rowBy, colBy, value }) {
    this.rowBy = rowBy; this.colBy = colBy; this.value = value;
    this.cells = new Map(); // rk -> Map(ck -> Acc)
    this.rowTotals = new Map(); // rk -> Acc
    this.colTotals = new Map(); // ck -> Acc
    this.grand = new Acc();
  }

  keys(record) {
    return [keyOf(record.values[this.rowBy]), this.colBy ? keyOf(record.values[this.colBy]) : NONE];
  }

  add(record) {
    const [rk, ck] = this.keys(record);
    const v = this.value ? record.values[this.value] : null;
    if (!this.cells.has(rk)) { this.cells.set(rk, new Map()); this.rowTotals.set(rk, new Acc()); }
    const row = this.cells.get(rk);
    if (!row.has(ck)) row.set(ck, new Acc());
    if (!this.colTotals.has(ck)) this.colTotals.set(ck, new Acc());
    row.get(ck).add(record, v); this.rowTotals.get(rk).add(record, v);
    this.colTotals.get(ck).add(record, v); this.grand.add(record, v);
    return [rk, ck];
  }

  remove(record) {
    const [rk, ck] = this.keys(record);
    const row = this.cells.get(rk);
    if (!row || !row.has(ck) || !row.get(ck).rows.has(record)) return null;
    row.get(ck).remove(record); this.rowTotals.get(rk).remove(record);
    this.colTotals.get(ck).remove(record); this.grand.remove(record);
    if (!row.get(ck).size) row.delete(ck);
    if (!this.rowTotals.get(rk).size) { this.cells.delete(rk); this.rowTotals.delete(rk); }
    if (!this.colTotals.get(ck).size) this.colTotals.delete(ck);
    return [rk, ck];
  }

  cell(rk, ck, agg) { return this.cells.get(rk)?.get(ck)?.result(agg) ?? null; }
  rowTotal(rk, agg) { return this.rowTotals.get(rk)?.result(agg) ?? null; }
  colTotal(ck, agg) { return this.colTotals.get(ck)?.result(agg) ?? null; }
  grandTotal(agg) { return this.grand.result(agg); }
  get rowCount() { return this.grand.size; }
}

function formatAgg(v, agg) {
  if (v === null || v === undefined) return "–";
  if (agg === "count") return v.toLocaleString();
  return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function option(value, label, selected) {
  const o = document.createElement("option");
  o.value = value;
  o.textContent = label;
  o.selected = selected;
  return o;
}

function labeledSelect(labelText, options) {
  const label = document.createElement("label");
  label.className = "pivot-control";
  const span = document.createElement("span");
  span.textContent = labelText;
  const select = document.createElement("select");
  select.append(...options);
  label.append(span, select);
  return { label, select };
}

function el(tag, text, cls) {
  const c = document.createElement(tag);
  if (text !== undefined) c.textContent = text;
  if (cls) c.className = cls;
  return c;
}

export class PivotView {
  constructor(controlsEl, tableEl, columnTypes, onConfigChange) {
    this.tableEl = tableEl;
    // Pivot on columns with a manageable number of distinct values; aggregate numeric ones.
    const groupable = columnTypes.filter((c) => c.categorical || c.type === "integer" || c.type === "string");
    const numeric = columnTypes.filter((c) => c.type === "integer" || c.type === "float");
    const defaultRow = (groupable.find((c) => c.categorical) || groupable[0])?.name;
    // Prefer a column called "value"; otherwise the last float column (often the measure).
    const floats = numeric.filter((c) => c.type === "float");
    const defaultValue = (numeric.find((c) => c.name.toLowerCase() === "value") || floats.at(-1) || numeric[0])?.name;

    this.rowBy = labeledSelect("Rows", groupable.map((c) => option(c.name, c.name, c.name === defaultRow)));
    this.colBy = labeledSelect("Columns", [option(NONE, "(none)", true),
      ...groupable.map((c) => option(c.name, c.name, false))]);
    this.value = labeledSelect("Value", numeric.map((c) => option(c.name, c.name, c.name === defaultValue)));
    this.agg = labeledSelect("Aggregate", Object.entries(AGGREGATES)
      .map(([k, a]) => option(k, a.label, k === "mean")));

    for (const s of [this.rowBy, this.colBy, this.value, this.agg]) {
      s.select.addEventListener("change", () => { this.syncControls(); onConfigChange(); });
    }
    controlsEl.replaceChildren(this.rowBy.label, this.colBy.label, this.agg.label, this.value.label);
    this.syncControls();
    this.model = null;
  }

  get config() {
    return {
      rowBy: this.rowBy.select.value,
      colBy: this.colBy.select.value || null,
      value: AGGREGATES[this.agg.select.value].needsValue ? this.value.select.value : null,
      agg: this.agg.select.value,
    };
  }

  syncControls() {
    this.value.label.hidden = !AGGREGATES[this.agg.select.value].needsValue;
  }

  // --- full build: only on settings or filter changes -----------------------------

  rebuild(records) {
    const cfg = this.config;
    this.cfg = cfg;
    if (!cfg.rowBy) { this.model = null; this.tableEl.replaceChildren(); return; }
    this.model = new PivotModel(cfg);
    for (const r of records) this.model.add(r);
    this.measure = cfg.value ? `${AGGREGATES[cfg.agg].label} of ${cfg.value}` : "Count";
    this.rowKeys = [...this.model.cells.keys()].sort(compareKeys);
    this.colKeys = [...this.model.colTotals.keys()].sort(compareKeys);
    this.rowEls = new Map(); // rk -> {tr, cells: Map(ck -> td), total: td|null}
    this.footCells = new Map(); // ck -> td

    this.caption = el("caption");
    const thead = el("thead");
    if (cfg.colBy) {
      const top = el("tr");
      this.groupTh = el("th", cfg.colBy, "group");
      this.groupTh.colSpan = Math.max(1, this.colKeys.length);
      top.append(el("th", ""), this.groupTh, el("th", ""));
      thead.appendChild(top);
    }
    this.headRow = el("tr");
    this.headRow.append(el("th", cfg.rowBy));
    if (cfg.colBy) {
      this.headRow.append(...this.colKeys.map((ck) => el("th", String(ck))));
      this.headRow.append(el("th", "Total", "total"));
    } else {
      this.headRow.append(el("th", this.measure));
    }
    thead.appendChild(this.headRow);

    this.tbody = el("tbody");
    for (const rk of this.rowKeys) this.tbody.appendChild(this.buildRow(rk));

    const tfoot = el("tfoot");
    const foot = el("tr");
    foot.append(el("th", "Total", "row-key"));
    if (cfg.colBy) {
      for (const ck of this.colKeys) {
        const td = el("td", formatAgg(this.model.colTotal(ck, cfg.agg), cfg.agg));
        this.footCells.set(ck, td);
        foot.append(td);
      }
    }
    this.grandEl = el("td", "", "total");
    foot.append(this.grandEl);
    tfoot.appendChild(foot);

    this.updateCaptionAndGrand(false);
    this.tableEl.replaceChildren(this.caption, thead, this.tbody, tfoot);
  }

  buildRow(rk) {
    const { agg, colBy } = this.cfg;
    const tr = el("tr");
    tr.append(el("th", String(rk), "row-key"));
    const cells = new Map();
    let total = null;
    if (colBy) {
      for (const ck of this.colKeys) {
        const td = el("td", formatAgg(this.model.cell(rk, ck, agg), agg));
        cells.set(ck, td);
        tr.append(td);
      }
      total = el("td", formatAgg(this.model.rowTotal(rk, agg), agg), "total");
      tr.append(total);
    } else {
      const td = el("td", formatAgg(this.model.rowTotal(rk, agg), agg));
      cells.set(NONE, td);
      tr.append(td);
    }
    this.rowEls.set(rk, { tr, cells, total });
    return tr;
  }

  // --- incremental updates ----------------------------------------------------------

  /** Apply rows that entered (`added`) and left (`removed`) the filtered set. */
  apply(added, removed) {
    if (!this.model || (!added.length && !removed.length)) return;
    const touchedRows = new Set();
    const touchedCols = new Set();
    const touchedCells = []; // [rk, ck]
    for (const r of removed) {
      const k = this.model.remove(r);
      if (k) { touchedRows.add(k[0]); touchedCols.add(k[1]); touchedCells.push(k); }
    }
    for (const r of added) {
      const k = this.model.add(r);
      touchedRows.add(k[0]); touchedCols.add(k[1]); touchedCells.push(k);
    }

    // Structure first: drop emptied rows/columns, insert new ones.
    for (const ck of touchedCols) {
      const exists = this.model.colTotals.has(ck);
      const shown = this.colKeys.includes(ck);
      if (exists && !shown) this.insertColumn(ck);
      else if (!exists && shown) this.removeColumn(ck);
    }
    for (const rk of touchedRows) {
      const exists = this.model.cells.has(rk);
      const shown = this.rowEls.has(rk);
      if (exists && !shown) this.insertRow(rk);
      else if (!exists && shown) this.removeRow(rk);
    }

    // Then values, only where something changed.
    const { agg, colBy } = this.cfg;
    for (const [rk, ck] of touchedCells) {
      const row = this.rowEls.get(rk);
      if (row && colBy) this.setText(row.cells.get(ck), formatAgg(this.model.cell(rk, ck, agg), agg));
    }
    for (const rk of touchedRows) {
      const row = this.rowEls.get(rk);
      if (!row) continue;
      if (colBy) this.setText(row.total, formatAgg(this.model.rowTotal(rk, agg), agg));
      else this.setText(row.cells.get(NONE), formatAgg(this.model.rowTotal(rk, agg), agg));
    }
    if (colBy) {
      for (const ck of touchedCols) {
        const td = this.footCells.get(ck);
        if (td) this.setText(td, formatAgg(this.model.colTotal(ck, agg), agg));
      }
    }
    this.updateCaptionAndGrand(true);
  }

  setText(td, text, animate = true) {
    if (!td || td.textContent === text) return;
    td.textContent = text;
    if (animate && td.animate) {
      const flash = getComputedStyle(td).getPropertyValue("--flash").trim() || "#e8f0ff";
      td.animate([{ backgroundColor: flash }, { backgroundColor: "transparent" }],
        { duration: 1200, easing: "ease-out" });
    }
  }

  updateCaptionAndGrand(animate) {
    const { agg, rowBy, colBy } = this.cfg;
    const n = this.model.rowCount;
    this.caption.textContent = n
      ? `${this.measure} by ${rowBy}${colBy ? ` × ${colBy}` : ""} · ${n.toLocaleString()} rows`
      : "No rows match the filters";
    this.setText(this.grandEl, formatAgg(this.model.grandTotal(agg), agg), animate);
  }

  insertRow(rk) {
    const i = insertSorted(this.rowKeys, rk);
    const tr = this.buildRow(rk);
    const next = this.rowKeys[i + 1];
    this.tbody.insertBefore(tr, next !== undefined ? this.rowEls.get(next).tr : null);
  }

  removeRow(rk) {
    this.rowEls.get(rk).tr.remove();
    this.rowEls.delete(rk);
    this.rowKeys.splice(this.rowKeys.indexOf(rk), 1);
  }

  insertColumn(ck) {
    if (!this.cfg.colBy) return; // the single NONE column always exists
    const { agg } = this.cfg;
    const i = insertSorted(this.colKeys, ck);
    const next = this.colKeys[i + 1];
    // Header: after the row-key <th>, before the next column's <th> or the Total <th>.
    this.headRow.insertBefore(el("th", String(ck)), this.headRow.children[i + 1]);
    this.groupTh.colSpan = this.colKeys.length;
    for (const [rk, row] of this.rowEls) {
      const td = el("td", formatAgg(this.model.cell(rk, ck, agg), agg));
      row.tr.insertBefore(td, next !== undefined ? row.cells.get(next) : row.total);
      row.cells.set(ck, td);
    }
    const td = el("td", formatAgg(this.model.colTotal(ck, agg), agg));
    this.grandEl.parentNode.insertBefore(td, next !== undefined ? this.footCells.get(next) : this.grandEl);
    this.footCells.set(ck, td);
  }

  removeColumn(ck) {
    if (!this.cfg.colBy) return;
    const i = this.colKeys.indexOf(ck);
    this.headRow.children[i + 1].remove();
    this.colKeys.splice(i, 1);
    this.groupTh.colSpan = Math.max(1, this.colKeys.length);
    for (const row of this.rowEls.values()) {
      row.cells.get(ck)?.remove();
      row.cells.delete(ck);
    }
    this.footCells.get(ck)?.remove();
    this.footCells.delete(ck);
  }
}
