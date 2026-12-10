// Per-column filters whose control matches the column's type (from the backend schema):
//   categorical (few distinct values)  -> checkboxes, one per value
//   integer / float                    -> min / max range
//   string                             -> case-insensitive "contains"
// Filters combine with AND. `matches(values)` tests one row's values object.

function makeId(name, suffix) {
  return `f-${name.replace(/[^\w-]/g, "_")}-${suffix}`;
}

function parseNumber(text) {
  if (text.trim() === "") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export class FilterBar {
  constructor(container, columnTypes, onChange) {
    this.container = container;
    this.onChange = onChange;
    this.filters = columnTypes.map((col) => this.buildFilter(col));
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "link-button";
    clear.textContent = "Clear filters";
    clear.addEventListener("click", () => this.clear());
    this.clearButton = clear;
    container.replaceChildren(...this.filters.map((f) => f.element), clear);
    this.updateState();
  }

  buildFilter(col) {
    const wrap = document.createElement("fieldset");
    wrap.className = "filter";
    const legend = document.createElement("legend");
    legend.textContent = col.name;
    wrap.appendChild(legend);
    const changed = () => { this.updateState(); this.onChange(); };

    if (col.categorical) {
      const boxes = col.values.map((value) => {
        const label = document.createElement("label");
        label.className = "chip";
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = true;
        box.addEventListener("change", changed);
        label.append(box, document.createTextNode(String(value)));
        wrap.appendChild(label);
        return { value, box };
      });
      return {
        col, element: wrap,
        active: () => boxes.some((b) => !b.box.checked),
        test: (v) => boxes.some((b) => b.box.checked && b.value === v),
        reset: () => boxes.forEach((b) => { b.box.checked = true; }),
      };
    }

    if (col.type === "integer" || col.type === "float") {
      const step = col.type === "integer" ? "1" : "any";
      const input = (which, placeholder) => {
        const el = document.createElement("input");
        el.type = "number";
        el.step = step;
        el.placeholder = placeholder;
        el.id = makeId(col.name, which);
        el.setAttribute("aria-label", `${col.name} ${which}`);
        el.addEventListener("input", changed);
        return el;
      };
      // Placeholders show the data range rounded outward so they fit the input.
      const fmt = (v, round) => (v === undefined ? "" : String(round(v)));
      const min = input("min", `min ${fmt(col.min, Math.floor)}`);
      const max = input("max", `max ${fmt(col.max, Math.ceil)}`);
      const dash = document.createElement("span");
      dash.textContent = "–";
      dash.className = "dash";
      wrap.append(min, dash, max);
      return {
        col, element: wrap,
        active: () => parseNumber(min.value) !== null || parseNumber(max.value) !== null,
        test: (v) => {
          const lo = parseNumber(min.value), hi = parseNumber(max.value);
          if (lo === null && hi === null) return true;
          if (typeof v !== "number") return false;
          return (lo === null || v >= lo) && (hi === null || v <= hi);
        },
        reset: () => { min.value = ""; max.value = ""; },
      };
    }

    const text = document.createElement("input");
    text.type = "search";
    text.placeholder = "contains…";
    text.setAttribute("aria-label", `${col.name} contains`);
    text.addEventListener("input", changed);
    wrap.appendChild(text);
    return {
      col, element: wrap,
      active: () => text.value.trim() !== "",
      test: (v) => {
        const q = text.value.trim().toLowerCase();
        return !q || (v !== null && v !== undefined && String(v).toLowerCase().includes(q));
      },
      reset: () => { text.value = ""; },
    };
  }

  get activeCount() {
    return this.filters.filter((f) => f.active()).length;
  }

  matches(values) {
    for (const f of this.filters) {
      if (f.active() && !f.test(values[f.col.name])) return false;
    }
    return true;
  }

  updateState() {
    for (const f of this.filters) f.element.classList.toggle("active", f.active());
    this.clearButton.hidden = this.activeCount === 0;
  }

  clear() {
    this.filters.forEach((f) => f.reset());
    this.updateState();
    this.onChange();
  }
}
