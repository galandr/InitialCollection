// Minimal live line chart on <canvas>. No dependencies.
//   const chart = new LineChart(containerEl, { windowSize: 120 });
//   chart.push({ seq, timestamp, value, sourceRow });
// Colors come from CSS custom properties on the container (--series-1, --grid, ...),
// so light/dark mode is handled in CSS.

const PAD = { top: 12, right: 16, bottom: 26, left: 48 };

function niceStep(range, targetTicks) {
  const raw = range / Math.max(1, targetTicks);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

function niceDomain(min, max, targetTicks = 5) {
  if (min === max) { min -= 1; max += 1; }
  const step = niceStep(max - min, targetTicks);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return { lo, hi, ticks, step };
}

function formatTick(v, step) {
  const decimals = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step)));
  return v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

const timeFmt = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour12: false });

export class LineChart {
  constructor(container, { windowSize = 120, label = "Value" } = {}) {
    this.container = container;
    this.windowSize = windowSize;
    this.label = label;
    this.points = [];
    this.hoverIndex = null;

    this.canvas = document.createElement("canvas");
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", `Line chart of ${label}; the same values are listed in the table below.`);
    this.tooltip = document.createElement("div");
    this.tooltip.className = "chart-tooltip";
    this.tooltip.hidden = true;
    container.append(this.canvas, this.tooltip);

    this.ctx = this.canvas.getContext("2d");
    new ResizeObserver(() => this.resize()).observe(container);
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.draw());
    this.canvas.addEventListener("pointermove", (e) => this.onPointer(e));
    this.canvas.addEventListener("pointerleave", () => { this.hoverIndex = null; this.draw(); });
    this.resize();
  }

  push(...points) {
    this.points.push(...points);
    if (this.points.length > this.windowSize) this.points.splice(0, this.points.length - this.windowSize);
    this.scheduleDraw();
  }

  scheduleDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = null; this.draw(); });
  }

  resize() {
    const { width, height } = this.container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  colors() {
    const s = getComputedStyle(this.container);
    const v = (name) => s.getPropertyValue(name).trim();
    return { series: v("--series-1"), grid: v("--grid"), text: v("--text-secondary"), surface: v("--surface-1") };
  }

  // Geometry for the current window. x is by slot, so the newest point is always at the right edge.
  layout() {
    const plotW = this.width - PAD.left - PAD.right;
    const plotH = this.height - PAD.top - PAD.bottom;
    const values = this.points.map((p) => p.value).filter((v) => v !== null && v !== undefined);
    const dom = values.length ? niceDomain(Math.min(...values), Math.max(...values)) : niceDomain(0, 100);
    const slots = Math.max(1, this.windowSize - 1);
    const offset = this.windowSize - this.points.length; // empty slots on the left while filling
    const x = (i) => PAD.left + ((i + offset) / slots) * plotW;
    const y = (v) => PAD.top + (1 - (v - dom.lo) / (dom.hi - dom.lo)) * plotH;
    return { plotW, plotH, dom, x, y, offset, slots };
  }

  draw() {
    const { ctx } = this;
    if (!this.width || !this.height) return;
    const c = this.colors();
    const L = this.layout();
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.font = "11px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

    // Y grid + labels: hairline, solid, recessive.
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.grid;
    ctx.fillStyle = c.text;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const t of L.dom.ticks) {
      const yy = Math.round(L.y(t)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(PAD.left, yy);
      ctx.lineTo(this.width - PAD.right, yy);
      ctx.stroke();
      ctx.fillText(formatTick(t, L.dom.step), PAD.left - 8, yy);
    }

    if (!this.points.length) return;

    // X labels: clock time at round sequence numbers (~5 across the window).
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const stepChoices = [5, 10, 15, 30, 60, 120, 300, 600];
    const xStep = stepChoices.find((s) => this.windowSize / s <= 6) || 600;
    this.points.forEach((p, i) => {
      if (p.seq % xStep !== 0) return;
      const xx = L.x(i);
      if (xx < PAD.left + 20 || xx > this.width - PAD.right - 20) return;
      ctx.fillText(timeFmt(p.timestamp), xx, this.height - PAD.bottom + 8);
    });

    // The line: 2px, round joins/caps. Gaps (null values) break the line.
    ctx.strokeStyle = c.series;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    let pen = false;
    this.points.forEach((p, i) => {
      if (p.value === null || p.value === undefined) { pen = false; return; }
      const xx = L.x(i), yy = L.y(p.value);
      if (pen) ctx.lineTo(xx, yy); else ctx.moveTo(xx, yy);
      pen = true;
    });
    ctx.stroke();

    // Crosshair on hover, otherwise mark the newest point.
    const idx = this.hoverIndex ?? this.points.length - 1;
    const p = this.points[idx];
    if (this.hoverIndex !== null) {
      const xx = Math.round(L.x(idx)) + 0.5;
      ctx.strokeStyle = c.text;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xx, PAD.top);
      ctx.lineTo(xx, this.height - PAD.bottom);
      ctx.stroke();
    }
    if (p && p.value !== null && p.value !== undefined) {
      // 8px dot with a 2px surface ring so it stays legible on top of the line.
      ctx.beginPath();
      ctx.arc(L.x(idx), L.y(p.value), 6, 0, Math.PI * 2);
      ctx.fillStyle = c.surface;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(L.x(idx), L.y(p.value), 4, 0, Math.PI * 2);
      ctx.fillStyle = c.series;
      ctx.fill();
    }
    this.updateTooltip(L);
  }

  onPointer(event) {
    if (!this.points.length) return;
    const rect = this.canvas.getBoundingClientRect();
    const L = this.layout();
    const px = event.clientX - rect.left;
    // Snap to the nearest data position.
    const i = Math.round(((px - PAD.left) / L.plotW) * L.slots) - L.offset;
    this.hoverIndex = Math.max(0, Math.min(this.points.length - 1, i));
    this.draw();
  }

  updateTooltip(L) {
    if (this.hoverIndex === null) { this.tooltip.hidden = true; return; }
    const p = this.points[this.hoverIndex];
    const value = document.createElement("strong");
    value.textContent = p.value === null || p.value === undefined ? "–" : p.value.toFixed(4);
    const meta = document.createElement("span");
    meta.textContent = `${this.label} · seq ${p.seq} · row ${p.sourceRow + 1} · ${timeFmt(p.timestamp)}`;
    this.tooltip.replaceChildren(value, meta);
    this.tooltip.hidden = false;

    const xx = L.x(this.hoverIndex);
    const w = this.tooltip.offsetWidth;
    const left = xx + 12 + w > this.width ? xx - 12 - w : xx + 12;
    this.tooltip.style.left = `${Math.max(0, left)}px`;
    this.tooltip.style.top = `${PAD.top}px`;
  }
}
