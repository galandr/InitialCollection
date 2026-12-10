// Pivot table: group rows by one column (and optionally across by a second), aggregating a
// numeric column. Totals are aggregated from the underlying rows, not from the cells, so
// mean/min/max totals are correct.

export const AGGREGATES = {
  count: { label: "Count", needsValue: false },
  sum: { label: "Sum", needsValue: true },
  mean: { label: "Mean", needsValue: true },
  min: { label: "Min", needsValue: true },
  max: { label: "Max", needsValue: true },
};

class Acc {
  constructor() { this.rows = 0; this.n = 0; this.sum = 0; this.min = Infinity; this.max = -Infinity; }
  add(v) {
    this.rows += 1;
    if (typeof v !== "number" || Number.isNaN(v)) return;
    this.n += 1; this.sum += v;
    if (v < this.min) this.min = v;
    if (v > this.max) this.max = v;
  }
  result(agg) {
    if (agg === "count") return this.rows;
    if (!this.n) return null;
    return agg === "sum" ? this.sum : agg === "mean" ? this.sum / this.n : agg === "min" ? this.min : this.max;
  }
}

const NONE = "";
const keyOf = (v) => (v === null || v === undefined ? "(blank)" : v);
const compareKeys = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b)));

/** Pure computation: records are {values: {...}} objects. */
export function computePivot(records, { rowBy, colBy, value, agg }) {
  const cells = new Map(); // row -> Map(col -> Acc)
  const rowTotals = new Map();
  const colTotals = new Map();
  const grand = new Acc();
  for (const r of records) {
    const rk = keyOf(r.values[rowBy]);
    const ck = colBy ? keyOf(r.values[colBy]) : NONE;
    const v = value ? r.values[value] : null;
    if (!cells.has(rk)) { cells.set(rk, new Map()); rowTotals.set(rk, new Acc()); }
    const row = cells.get(rk);
    if (!row.has(ck)) row.set(ck, new Acc());
    if (!colTotals.has(ck)) colTotals.set(ck, new Acc());
    row.get(ck).add(v); rowTotals.get(rk).add(v); colTotals.get(ck).add(v); grand.add(v);
  }
  const rowKeys = [...cells.keys()].sort(compareKeys);
  const colKeys = [...colTotals.keys()].sort(compareKeys);
  const get = (rk, ck) => cells.get(rk)?.get(ck)?.result(agg) ?? null;
  return {
    rowKeys, colKeys, get,
    rowTotal: (rk) => rowTotals.get(rk).result(agg),
    colTotal: (ck) => colTotals.get(ck).result(agg),
    grandTotal: grand.result(agg),
  };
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

export class PivotView {
  constructor(controlsEl, tableEl, columnTypes, onChange) {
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
      s.select.addEventListener("change", () => { this.syncControls(); onChange(); });
    }
    controlsEl.replaceChildren(this.rowBy.label, this.colBy.label, this.agg.label, this.value.label);
    this.syncControls();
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

  render(records) {
    const cfg = this.config;
    const table = this.tableEl;
    if (!cfg.rowBy) { table.replaceChildren(); return; }
    const p = computePivot(records, cfg);
    const measure = cfg.value ? `${AGGREGATES[cfg.agg].label} of ${cfg.value}` : "Count";
    const cell = (tag, text, cls) => {
      const c = document.createElement(tag);
      c.textContent = text;
      if (cls) c.className = cls;
      return c;
    };

    const thead = document.createElement("thead");
    if (cfg.colBy) {
      const top = document.createElement("tr");
      top.append(cell("th", ""), Object.assign(cell("th", cfg.colBy, "group"), { colSpan: p.colKeys.length }), cell("th", ""));
      thead.appendChild(top);
    }
    const head = document.createElement("tr");
    head.append(cell("th", cfg.rowBy));
    if (cfg.colBy) head.append(...p.colKeys.map((k) => cell("th", String(k))));
    else head.append(cell("th", measure));
    if (cfg.colBy) head.append(cell("th", "Total", "total"));
    thead.appendChild(head);

    const tbody = document.createElement("tbody");
    for (const rk of p.rowKeys) {
      const tr = document.createElement("tr");
      tr.append(cell("th", String(rk), "row-key"));
      if (cfg.colBy) {
        tr.append(...p.colKeys.map((ck) => cell("td", formatAgg(p.get(rk, ck), cfg.agg))));
        tr.append(cell("td", formatAgg(p.rowTotal(rk), cfg.agg), "total"));
      } else {
        tr.append(cell("td", formatAgg(p.rowTotal(rk), cfg.agg)));
      }
      tbody.appendChild(tr);
    }

    const tfoot = document.createElement("tfoot");
    const foot = document.createElement("tr");
    foot.append(cell("th", "Total", "row-key"));
    if (cfg.colBy) foot.append(...p.colKeys.map((ck) => cell("td", formatAgg(p.colTotal(ck), cfg.agg))));
    foot.append(cell("td", formatAgg(p.grandTotal, cfg.agg), "total"));
    tfoot.appendChild(foot);

    const caption = cell("caption", records.length
      ? `${measure} by ${cfg.rowBy}${cfg.colBy ? ` × ${cfg.colBy}` : ""} · ${records.length.toLocaleString()} rows`
      : "No rows match the filters");
    table.replaceChildren(caption, thead, tbody, tfoot);
  }
}
