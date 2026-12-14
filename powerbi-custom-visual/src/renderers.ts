import {
  PALETTE,
  DataPoint,
  buildCircularSlices,
  buildSmoothPath,
  computeNiceScale,
  computeStats,
  computeTreemapRects,
  describeArcSector,
  formatCompact,
  polarToCartesian,
  svgEl,
  truncateLabel,
} from "./chartMath";

export interface RenderOptions {
  chartType: string;
  data: DataPoint[];
  width: number;
  height: number;
  accentColor: string;
  showValues: boolean;
  anchorZero: boolean;
  measureName: string;
  targetName?: string;
  onHover?: (evt: MouseEvent, point: DataPoint, extra?: string) => void;
  onLeave?: () => void;
  onSelect?: (evt: MouseEvent, point: DataPoint) => void;
}

const GRID_STROKE = "rgba(148, 163, 184, 0.22)";
const AXIS_TEXT = "#64748b";
const LABEL_TEXT = "#334155";

function attachInteractive(
  el: SVGElement,
  point: DataPoint,
  opts: RenderOptions,
  extra?: string
): void {
  el.setAttribute("class", `${el.getAttribute("class") || ""} docdash-pbi-item`.trim());
  el.addEventListener("mousemove", (e: Event) => opts.onHover?.(e as MouseEvent, point, extra));
  el.addEventListener("mouseleave", () => opts.onLeave?.());
  el.addEventListener("click", (e: Event) => opts.onSelect?.(e as MouseEvent, point));
}

interface AxisFrame {
  plotX: number;
  plotY: number;
  plotW: number;
  plotH: number;
  scale: ReturnType<typeof computeNiceScale>;
  yFor: (v: number) => number;
  zeroY: number;
}

function drawCartesianFrame(
  svg: SVGSVGElement,
  w: number,
  h: number,
  minV: number,
  maxV: number,
  anchorZero: boolean,
  pad = { top: 20, right: 20, bottom: 44, left: 54 }
): AxisFrame {
  const plotX = pad.left;
  const plotY = pad.top;
  const plotW = Math.max(80, w - pad.left - pad.right);
  const plotH = Math.max(60, h - pad.top - pad.bottom);
  const scale = computeNiceScale(minV, maxV, 5, anchorZero);
  const span = scale.max - scale.min || 1;
  const yFor = (v: number) => plotY + plotH - ((v - scale.min) / span) * plotH;
  const zeroY = yFor(scale.min <= 0 && scale.max >= 0 ? 0 : scale.min);

  for (const tick of scale.ticks) {
    const ty = yFor(tick);
    svg.appendChild(
      svgEl("line", {
        x1: plotX,
        y1: ty,
        x2: plotX + plotW,
        y2: ty,
        stroke: GRID_STROKE,
        "stroke-dasharray": tick === 0 ? undefined : "3 3",
      })
    );
    svg.appendChild(
      svgEl(
        "text",
        {
          x: plotX - 8,
          y: ty + 3.5,
          "text-anchor": "end",
          fill: AXIS_TEXT,
          "font-size": 10,
        },
        formatCompact(tick)
      )
    );
  }

  svg.appendChild(
    svgEl("line", {
      x1: plotX,
      y1: plotY + plotH,
      x2: plotX + plotW,
      y2: plotY + plotH,
      stroke: GRID_STROKE,
    })
  );

  return { plotX, plotY, plotW, plotH, scale, yFor, zeroY };
}

function drawXLabel(svg: SVGSVGElement, x: number, y: number, label: string): void {
  svg.appendChild(
    svgEl(
      "text",
      {
        x,
        y,
        "text-anchor": "middle",
        fill: AXIS_TEXT,
        "font-size": 10,
      },
      truncateLabel(label, 12)
    )
  );
}

function renderColumnLike(svg: SVGSVGElement, opts: RenderOptions): void {
  const { data, width, height, accentColor, showValues, anchorZero, chartType } = opts;
  const vals = data.map((d) => d.value);
  const targets = data.map((d) => (d.target !== undefined ? d.target : d.value));
  const frame = drawCartesianFrame(
    svg,
    width,
    height,
    Math.min(...vals, ...(chartType === "combo" ? targets : [0])),
    Math.max(...vals, ...(chartType === "combo" ? targets : [0])),
    anchorZero
  );

  const slotW = frame.plotW / Math.max(1, data.length);
  const barW = Math.min(48, Math.max(6, slotW * 0.62));
  const labelEvery = Math.max(1, Math.ceil(data.length / 8));
  const linePts: { x: number; y: number }[] = [];

  data.forEach((d, idx) => {
    const cx = frame.plotX + slotW * idx + slotW / 2;
    const x = cx - barW / 2;
    const valY = frame.yFor(d.value);
    const topY = Math.min(valY, frame.zeroY);
    const barH = Math.max(2, Math.abs(frame.zeroY - valY));
    const fill = chartType === "ribbon" ? PALETTE[idx % PALETTE.length] : idx === 0 ? accentColor : d.color;

    const rect = svgEl("rect", {
      x,
      y: topY,
      width: barW,
      height: barH,
      rx: 3,
      fill,
      opacity: chartType === "ribbon" ? 0.85 : 0.92,
    });
    attachInteractive(rect, d, opts);
    svg.appendChild(rect);

    if (chartType === "combo") {
      const targetV = d.target !== undefined ? d.target : d.value * 0.88;
      linePts.push({ x: cx, y: frame.yFor(targetV) });
    }

    if (showValues && data.length <= 16) {
      svg.appendChild(
        svgEl(
          "text",
          {
            x: cx,
            y: Math.max(12, topY - 4),
            "text-anchor": "middle",
            fill: LABEL_TEXT,
            "font-size": 10,
            "font-weight": 600,
          },
          formatCompact(d.value)
        )
      );
    }

    if (idx % labelEvery === 0) {
      drawXLabel(svg, cx, frame.plotY + frame.plotH + 16, d.label);
    }
  });

  if (chartType === "combo" && linePts.length > 1) {
    svg.appendChild(
      svgEl("path", {
        d: buildSmoothPath(linePts),
        fill: "none",
        stroke: "#F59E0B",
        "stroke-width": 2.4,
      })
    );
    linePts.forEach((pt, idx) => {
      const dot = svgEl("circle", { cx: pt.x, cy: pt.y, r: 3.5, fill: "#F59E0B", stroke: "#FFFFFF", "stroke-width": 1.2 });
      attachInteractive(dot, data[idx], opts, `Target: ${formatCompact(data[idx].target ?? data[idx].value * 0.88)}`);
      svg.appendChild(dot);
    });
  }
}

function renderHorizontalBar(svg: SVGSVGElement, opts: RenderOptions): void {
  const { data, width, height, showValues, chartType } = opts;
  const maxAbs = Math.max(1, ...data.map((d) => Math.abs(d.value)));
  const totalAbs = data.reduce((s, d) => s + Math.abs(d.value), 0) || 1;
  const left = 112;
  const right = 54;
  const top = 16;
  const bottom = 20;
  const plotW = Math.max(80, width - left - right);
  const plotH = Math.max(60, height - top - bottom);

  if (chartType === "stacked_100") {
    let cursorX = left;
    const barY = top + plotH * 0.25;
    const barH = Math.max(28, plotH * 0.32);
    data.forEach((d, idx) => {
      const segW = Math.max(2, (Math.abs(d.value) / totalAbs) * plotW);
      const rect = svgEl("rect", {
        x: cursorX,
        y: barY,
        width: segW,
        height: barH,
        fill: PALETTE[idx % PALETTE.length],
        stroke: "#FFFFFF",
        "stroke-width": 1,
      });
      const pct = ((Math.abs(d.value) / totalAbs) * 100).toFixed(1);
      attachInteractive(rect, d, opts, `${pct}% share`);
      svg.appendChild(rect);
      if (segW > 36) {
        svg.appendChild(
          svgEl(
            "text",
            { x: cursorX + segW / 2, y: barY + barH / 2 + 4, "text-anchor": "middle", fill: "#FFFFFF", "font-size": 10, "font-weight": 600 },
            `${pct}%`
          )
        );
      }
      cursorX += segW;
    });

    const cols = Math.min(4, Math.max(2, data.length));
    data.slice(0, 8).forEach((d, idx) => {
      const lx = left + (idx % cols) * (plotW / cols);
      const ly = barY + barH + 26 + Math.floor(idx / cols) * 18;
      svg.appendChild(svgEl("rect", { x: lx, y: ly - 8, width: 10, height: 10, rx: 2, fill: PALETTE[idx % PALETTE.length] }));
      svg.appendChild(svgEl("text", { x: lx + 14, y: ly, fill: AXIS_TEXT, "font-size": 10 }, truncateLabel(d.label, 14)));
    });
    return;
  }

  const rowItems = data.slice(0, 14);
  const rowH = plotH / Math.max(1, rowItems.length);
  const barH = Math.min(22, Math.max(6, rowH * 0.6));
  const avg = rowItems.reduce((s, d) => s + d.value, 0) / Math.max(1, rowItems.length);

  rowItems.forEach((d, idx) => {
    const cy = top + rowH * idx + rowH / 2;
    const isNeg = chartType === "butterfly" ? d.value < avg : d.value < 0;
    svg.appendChild(
      svgEl("text", { x: left - 8, y: cy + 3.5, "text-anchor": "end", fill: AXIS_TEXT, "font-size": 10 }, truncateLabel(d.label, 15))
    );

    if (chartType === "butterfly") {
      const midX = left + plotW / 2;
      const dev = d.value - avg;
      const maxDev = Math.max(1, ...rowItems.map((p) => Math.abs(p.value - avg)));
      const w = (Math.abs(dev) / maxDev) * (plotW * 0.45);
      const x = dev >= 0 ? midX : midX - w;
      const rect = svgEl("rect", {
        x,
        y: cy - barH / 2,
        width: Math.max(2, w),
        height: barH,
        rx: 3,
        fill: dev >= 0 ? "#10B981" : "#EF4444",
      });
      attachInteractive(rect, d, opts, `vs Avg: ${dev >= 0 ? "+" : ""}${formatCompact(dev)}`);
      svg.appendChild(rect);
      svg.appendChild(svgEl("line", { x1: midX, y1: top, x2: midX, y2: top + plotH, stroke: GRID_STROKE }));
    } else {
      const w = (Math.abs(d.value) / maxAbs) * plotW;
      svg.appendChild(svgEl("rect", { x: left, y: cy - barH / 2, width: plotW, height: barH, rx: 3, fill: "rgba(148,163,184,0.1)" }));
      const rect = svgEl("rect", {
        x: left,
        y: cy - barH / 2,
        width: Math.max(3, w),
        height: barH,
        rx: 3,
        fill: isNeg ? "#EF4444" : PALETTE[idx % PALETTE.length],
      });
      attachInteractive(rect, d, opts);
      svg.appendChild(rect);
      if (showValues) {
        svg.appendChild(
          svgEl("text", { x: left + Math.max(3, w) + 6, y: cy + 3.5, fill: LABEL_TEXT, "font-size": 10, "font-weight": 600 }, formatCompact(d.value))
        );
      }
    }
  });
}

function renderLineLike(svg: SVGSVGElement, opts: RenderOptions): void {
  const { data, width, height, accentColor, showValues, anchorZero, chartType } = opts;
  const vals = data.map((d) => d.value);
  const stats = computeStats(vals);
  const upperCtrl = stats.mean + stats.stdDev;
  const lowerCtrl = stats.mean - stats.stdDev;
  const minVal = chartType === "control_band" ? Math.min(...vals, lowerCtrl) : Math.min(...vals);
  const maxVal = chartType === "control_band" ? Math.max(...vals, upperCtrl) : Math.max(...vals);
  const frame = drawCartesianFrame(svg, width, height, minVal, maxVal, anchorZero);

  const stepX = data.length > 1 ? frame.plotW / (data.length - 1) : frame.plotW / 2;
  const pts = data.map((d, idx) => ({
    x: data.length > 1 ? frame.plotX + idx * stepX : frame.plotX + frame.plotW / 2,
    y: frame.yFor(d.value),
  }));

  if (chartType === "control_band") {
    const uy = frame.yFor(upperCtrl);
    const ly = frame.yFor(lowerCtrl);
    const my = frame.yFor(stats.mean);
    svg.appendChild(
      svgEl("rect", {
        x: frame.plotX,
        y: Math.min(uy, ly),
        width: frame.plotW,
        height: Math.max(2, Math.abs(ly - uy)),
        fill: "rgba(37, 99, 235, 0.12)",
      })
    );
    svg.appendChild(
      svgEl("line", {
        x1: frame.plotX,
        y1: my,
        x2: frame.plotX + frame.plotW,
        y2: my,
        stroke: "#2563EB",
        "stroke-dasharray": "5 4",
        "stroke-width": 1.2,
      })
    );
  }

  let pathD = buildSmoothPath(pts);
  if (chartType === "step_line" && pts.length > 1) {
    pathD = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      pathD += ` L ${pts[i].x} ${pts[i - 1].y} L ${pts[i].x} ${pts[i].y}`;
    }
  }

  if ((chartType === "area" || chartType === "step_line" || chartType === "stream") && pts.length > 1) {
    const baseY = frame.plotY + frame.plotH;
    const areaD = `${pathD} L ${pts[pts.length - 1].x} ${baseY} L ${pts[0].x} ${baseY} Z`;
    svg.appendChild(svgEl("path", { d: areaD, fill: accentColor, opacity: 0.18 }));
  }

  svg.appendChild(svgEl("path", { d: pathD, fill: "none", stroke: accentColor, "stroke-width": 2.4 }));

  const labelEvery = Math.max(1, Math.ceil(data.length / 8));
  pts.forEach((pt, idx) => {
    const d = data[idx];
    const dot = svgEl("circle", {
      cx: pt.x,
      cy: pt.y,
      r: 4,
      fill: chartType === "control_band" && (d.value > upperCtrl || d.value < lowerCtrl) ? "#EF4444" : accentColor,
      stroke: "#FFFFFF",
      "stroke-width": 1.4,
    });
    attachInteractive(dot, d, opts, chartType === "control_band" ? `Mean: ${formatCompact(stats.mean)}` : undefined);
    svg.appendChild(dot);

    if (showValues && data.length <= 12) {
      svg.appendChild(
        svgEl("text", { x: pt.x, y: pt.y - 8, "text-anchor": "middle", fill: LABEL_TEXT, "font-size": 9.5, "font-weight": 600 }, formatCompact(d.value))
      );
    }
    if (idx % labelEvery === 0) {
      drawXLabel(svg, pt.x, frame.plotY + frame.plotH + 16, d.label);
    }
  });
}

function renderParetoAndWaterfall(svg: SVGSVGElement, opts: RenderOptions): void {
  const { data, width, height, chartType, showValues } = opts;
  if (chartType === "pareto") {
    const sorted = [...data].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 12);
    const total = sorted.reduce((s, d) => s + Math.abs(d.value), 0) || 1;
    const frame = drawCartesianFrame(svg, width, height, 0, Math.max(1, ...sorted.map((d) => d.value)), true);
    const slotW = frame.plotW / Math.max(1, sorted.length);
    const barW = Math.min(40, slotW * 0.6);
    const cumPts: { x: number; y: number }[] = [];
    let cum = 0;

    sorted.forEach((d, idx) => {
      cum += Math.abs(d.value);
      const pct = (cum / total) * 100;
      const cx = frame.plotX + slotW * idx + slotW / 2;
      const valY = frame.yFor(d.value);
      const rect = svgEl("rect", {
        x: cx - barW / 2,
        y: valY,
        width: barW,
        height: Math.max(2, frame.zeroY - valY),
        rx: 3,
        fill: "#2563EB",
        opacity: 0.85,
      });
      attachInteractive(rect, d, opts, `Cumulative: ${pct.toFixed(1)}%`);
      svg.appendChild(rect);
      cumPts.push({ x: cx, y: frame.plotY + frame.plotH - (pct / 100) * frame.plotH });
      drawXLabel(svg, cx, frame.plotY + frame.plotH + 16, d.label);
    });

    svg.appendChild(svgEl("path", { d: buildSmoothPath(cumPts), fill: "none", stroke: "#F59E0B", "stroke-width": 2.2 }));
    cumPts.forEach((p) => {
      svg.appendChild(svgEl("circle", { cx: p.x, cy: p.y, r: 3.5, fill: "#F59E0B", stroke: "#FFFFFF", "stroke-width": 1.2 }));
    });
    return;
  }

  // Waterfall
  let running = 0;
  const steps = data.slice(0, 12).map((d) => {
    const start = running;
    running += d.value;
    return { ...d, start, end: running };
  });
  const allBounds = [0, ...steps.flatMap((s) => [s.start, s.end])];
  const frame = drawCartesianFrame(svg, width, height, Math.min(...allBounds), Math.max(...allBounds), true);
  const slotW = frame.plotW / Math.max(1, steps.length);
  const barW = Math.min(44, slotW * 0.62);

  steps.forEach((s, idx) => {
    const cx = frame.plotX + slotW * idx + slotW / 2;
    const y1 = frame.yFor(s.start);
    const y2 = frame.yFor(s.end);
    const topY = Math.min(y1, y2);
    const h = Math.max(3, Math.abs(y1 - y2));
    const fill = s.value >= 0 ? "#10B981" : "#EF4444";
    const rect = svgEl("rect", { x: cx - barW / 2, y: topY, width: barW, height: h, rx: 3, fill });
    attachInteractive(rect, s, opts, `Running Total: ${formatCompact(s.end)}`);
    svg.appendChild(rect);
    if (showValues) {
      svg.appendChild(
        svgEl("text", { x: cx, y: Math.max(12, topY - 4), "text-anchor": "middle", fill: LABEL_TEXT, "font-size": 9.5, "font-weight": 600 }, formatCompact(s.value))
      );
    }
    drawXLabel(svg, cx, frame.plotY + frame.plotH + 16, s.label);
  });
}

function renderPointVariants(svg: SVGSVGElement, opts: RenderOptions): void {
  const { data, width, height, chartType, anchorZero } = opts;
  const vals = data.flatMap((d) => (d.target !== undefined ? [d.value, d.target] : [d.value]));
  const frame = drawCartesianFrame(svg, width, height, Math.min(...vals), Math.max(...vals), anchorZero);
  const slotW = frame.plotW / Math.max(1, data.length);
  const items = data.slice(0, 14);
  const usedSlot = frame.plotW / Math.max(1, items.length);

  items.forEach((d, idx) => {
    const cx = frame.plotX + usedSlot * idx + usedSlot / 2;
    const valY = frame.yFor(d.value);
    const targetV = d.target !== undefined ? d.target : d.value * 0.85;
    const tarY = frame.yFor(targetV);

    if (chartType === "lollipop") {
      svg.appendChild(svgEl("line", { x1: cx, y1: frame.zeroY, x2: cx, y2: valY, stroke: d.color, "stroke-width": 2.4 }));
      const dot = svgEl("circle", { cx, cy: valY, r: 5.5, fill: d.color, stroke: "#FFFFFF", "stroke-width": 1.5 });
      attachInteractive(dot, d, opts);
      svg.appendChild(dot);
    } else if (chartType === "dumbbell" || chartType === "bullet" || chartType === "slope") {
      svg.appendChild(svgEl("line", { x1: cx, y1: valY, x2: cx, y2: tarY, stroke: "#94A3B8", "stroke-width": 2 }));
      const c1 = svgEl("circle", { cx, cy: valY, r: 5, fill: "#2563EB", stroke: "#FFFFFF", "stroke-width": 1.3 });
      const c2 = svgEl("circle", { cx, cy: tarY, r: 4.5, fill: "#F59E0B", stroke: "#FFFFFF", "stroke-width": 1.3 });
      attachInteractive(c1, d, opts, `Target: ${formatCompact(targetV)}`);
      attachInteractive(c2, d, opts, `Target: ${formatCompact(targetV)}`);
      svg.appendChild(c1);
      svg.appendChild(c2);
    } else {
      // dot_plot / scatter / box_plot / gantt / histogram
      const r = chartType === "scatter" ? Math.min(12, Math.max(4, Math.sqrt(Math.abs(d.value)) % 10 + 4)) : 5.5;
      const dot = svgEl("circle", { cx: chartType === "dot_plot" || chartType === "scatter" ? cx : frame.plotX + slotW * idx + slotW / 2, cy: valY, r, fill: PALETTE[idx % PALETTE.length], opacity: 0.88 });
      attachInteractive(dot, d, opts);
      svg.appendChild(dot);
    }
    drawXLabel(svg, cx, frame.plotY + frame.plotH + 16, d.label);
  });
}

function renderCircularAndMosaic(svg: SVGSVGElement, opts: RenderOptions): void {
  const { data, width, height, chartType } = opts;

  if (chartType === "waffle") {
    const topItems = data.slice(0, 6);
    const total = topItems.reduce((s, d) => s + Math.abs(d.value), 0) || 1;
    const cells: { item: DataPoint; color: string }[] = [];
    topItems.forEach((d, idx) => {
      const count = Math.max(1, Math.round((Math.abs(d.value) / total) * 100));
      for (let k = 0; k < count && cells.length < 100; k++) {
        cells.push({ item: d, color: PALETTE[idx % PALETTE.length] });
      }
    });
    while (cells.length < 100 && topItems.length) {
      cells.push({ item: topItems[topItems.length - 1], color: PALETTE[(topItems.length - 1) % PALETTE.length] });
    }
    const gridSize = Math.min(width - 130, height - 24);
    const cellStep = Math.max(10, Math.floor(gridSize / 10));
    const startX = 16;
    const startY = Math.max(12, (height - cellStep * 10) / 2);

    cells.forEach((cell, idx) => {
      const col = idx % 10;
      const row = 9 - Math.floor(idx / 10);
      const rect = svgEl("rect", {
        x: startX + col * cellStep,
        y: startY + row * cellStep,
        width: cellStep - 2,
        height: cellStep - 2,
        rx: 2,
        fill: cell.color,
      });
      attachInteractive(rect, cell.item, opts);
      svg.appendChild(rect);
    });

    const legX = startX + cellStep * 10 + 18;
    topItems.forEach((d, idx) => {
      const ly = startY + 14 + idx * 20;
      svg.appendChild(svgEl("rect", { x: legX, y: ly - 9, width: 10, height: 10, rx: 2, fill: PALETTE[idx % PALETTE.length] }));
      svg.appendChild(svgEl("text", { x: legX + 15, y: ly, fill: LABEL_TEXT, "font-size": 10.5 }, `${truncateLabel(d.label, 12)} (${((Math.abs(d.value) / total) * 100).toFixed(0)}%)`));
    });
    return;
  }

  if (chartType === "gauge") {
    const first = data[0] || { label: "Score", value: 0, index: 1, color: PALETTE[0] };
    const maxVal = Math.max(100, ...data.map((d) => Math.abs(d.value) * 1.25));
    const pct = Math.min(1, Math.max(0, Math.abs(first.value) / maxVal));
    const cx = width / 2;
    const cy = height * 0.72;
    const rOuter = Math.min(width * 0.36, height * 0.56);
    const rInner = rOuter * 0.68;

    svg.appendChild(svgEl("path", { d: describeArcSector(cx, cy, rOuter, rInner, -90, 90), fill: "rgba(148,163,184,0.22)" }));
    const active = svgEl("path", { d: describeArcSector(cx, cy, rOuter, rInner, -90, -90 + pct * 180), fill: opts.accentColor });
    attachInteractive(active, first, opts, `${(pct * 100).toFixed(1)}% of scale`);
    svg.appendChild(active);
    svg.appendChild(svgEl("text", { x: cx, y: cy - 8, "text-anchor": "middle", fill: LABEL_TEXT, "font-size": 22, "font-weight": 700 }, formatCompact(first.value)));
    svg.appendChild(svgEl("text", { x: cx, y: cy + 16, "text-anchor": "middle", fill: AXIS_TEXT, "font-size": 11 }, truncateLabel(first.label, 22)));
    return;
  }

  if (chartType === "radar") {
    const items = data.slice(0, 8);
    const maxV = Math.max(1, ...items.map((d) => Math.abs(d.value)));
    const cx = width / 2;
    const cy = height / 2;
    const r = Math.min(width, height) * 0.34;
    for (let ring = 1; ring <= 4; ring++) {
      svg.appendChild(svgEl("circle", { cx, cy, r: (r * ring) / 4, fill: "none", stroke: GRID_STROKE }));
    }
    const polyPts: string[] = [];
    items.forEach((d, idx) => {
      const ang = (idx / Math.max(1, items.length)) * 360;
      const axisPt = polarToCartesian(cx, cy, r, ang);
      svg.appendChild(svgEl("line", { x1: cx, y1: cy, x2: axisPt.x, y2: axisPt.y, stroke: GRID_STROKE }));
      const lblPt = polarToCartesian(cx, cy, r + 16, ang);
      svg.appendChild(svgEl("text", { x: lblPt.x, y: lblPt.y + 3, "text-anchor": "middle", fill: AXIS_TEXT, "font-size": 9.5 }, truncateLabel(d.label, 10)));
      const pt = polarToCartesian(cx, cy, (Math.abs(d.value) / maxV) * r, ang);
      polyPts.push(`${pt.x},${pt.y}`);
    });
    svg.appendChild(svgEl("polygon", { points: polyPts.join(" "), fill: opts.accentColor, "fill-opacity": 0.24, stroke: opts.accentColor, "stroke-width": 2 }));
    items.forEach((d, idx) => {
      const ang = (idx / Math.max(1, items.length)) * 360;
      const pt = polarToCartesian(cx, cy, (Math.abs(d.value) / maxV) * r, ang);
      const dot = svgEl("circle", { cx: pt.x, cy: pt.y, r: 4, fill: opts.accentColor, stroke: "#FFFFFF", "stroke-width": 1.2 });
      attachInteractive(dot, d, opts);
      svg.appendChild(dot);
    });
    return;
  }

  // Pie / Donut / Semi-Donut / Nightingale Rose / Sunburst
  const isSemi = chartType === "semi_donut";
  const isNightingale = chartType === "nightingale";
  const rOuterMax = Math.min(width * 0.34, height * (isSemi ? 0.56 : 0.42));
  const rInner = chartType === "donut" || isSemi ? rOuterMax * 0.54 : chartType === "sunburst" ? rOuterMax * 0.3 : 0;
  const cx = width * 0.36;
  const cy = isSemi ? height * 0.72 : height / 2;
  const slices = buildCircularSlices(data.slice(0, 8), isSemi ? -90 : 0, isSemi ? 180 : 360);
  const maxSliceVal = Math.max(1, ...slices.map((s) => Math.abs(s.value)));

  slices.forEach((s) => {
    const ro = isNightingale ? Math.max(rOuterMax * 0.35, (Math.abs(s.value) / maxSliceVal) * rOuterMax) : rOuterMax;
    const path = svgEl("path", {
      d: describeArcSector(cx, cy, ro, rInner, s.startAngle, s.endAngle),
      fill: s.color,
      stroke: "#FFFFFF",
      "stroke-width": 1.5,
    });
    attachInteractive(path, s, opts, `${s.pct.toFixed(1)}%`);
    svg.appendChild(path);
  });

  // Legend on right side
  const legX = cx + rOuterMax + 24;
  slices.forEach((s, idx) => {
    const ly = 24 + idx * 20;
    if (ly > height - 10) return;
    svg.appendChild(svgEl("rect", { x: legX, y: ly - 9, width: 10, height: 10, rx: 2, fill: s.color }));
    svg.appendChild(
      svgEl("text", { x: legX + 15, y: ly, fill: LABEL_TEXT, "font-size": 10 }, `${truncateLabel(s.label, 14)} · ${s.pct.toFixed(0)}%`)
    );
  });
}

function renderHierarchiesAndFlows(svg: SVGSVGElement, opts: RenderOptions): void {
  const { data, width, height, chartType } = opts;

  if (chartType === "treemap" || chartType === "mekko") {
    const rects = computeTreemapRects(data.slice(0, 14), 10, 10, Math.max(60, width - 20), Math.max(60, height - 20));
    rects.forEach((r, idx) => {
      const box = svgEl("rect", {
        x: r.x + 1,
        y: r.y + 1,
        width: Math.max(2, r.w - 2),
        height: Math.max(2, r.h - 2),
        rx: 4,
        fill: PALETTE[idx % PALETTE.length],
        opacity: 0.9,
      });
      attachInteractive(box, r, opts);
      svg.appendChild(box);
      if (r.w > 52 && r.h > 26) {
        svg.appendChild(svgEl("text", { x: r.x + 8, y: r.y + 18, fill: "#FFFFFF", "font-size": 10.5, "font-weight": 600 }, truncateLabel(r.label, Math.floor(r.w / 7))));
        if (r.h > 40) {
          svg.appendChild(svgEl("text", { x: r.x + 8, y: r.y + 33, fill: "rgba(255,255,255,0.88)", "font-size": 10 }, formatCompact(r.value)));
        }
      }
    });
    return;
  }

  if (chartType === "funnel") {
    const sorted = [...data].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 8);
    const maxV = Math.max(1, ...sorted.map((d) => Math.abs(d.value)));
    const rowH = (height - 24) / Math.max(1, sorted.length);
    const maxW = width * 0.68;
    const cx = width / 2;
    sorted.forEach((d, idx) => {
      const w = Math.max(48, (Math.abs(d.value) / maxV) * maxW);
      const y = 12 + idx * rowH;
      const rect = svgEl("rect", {
        x: cx - w / 2,
        y: y + 2,
        width: w,
        height: Math.max(12, rowH - 5),
        rx: 4,
        fill: PALETTE[idx % PALETTE.length],
      });
      attachInteractive(rect, d, opts);
      svg.appendChild(rect);
      svg.appendChild(
        svgEl("text", { x: cx, y: y + rowH / 2 + 4, "text-anchor": "middle", fill: "#FFFFFF", "font-size": 10.5, "font-weight": 600 }, `${truncateLabel(d.label, 14)}: ${formatCompact(d.value)}`)
      );
    });
    return;
  }

  if (chartType === "sankey" || chartType === "decomposition_tree" || chartType === "network") {
    const items = data.slice(0, 8);
    const total = items.reduce((s, d) => s + Math.abs(d.value), 0) || 1;
    const rootX = 24;
    const rootY = height / 2;
    svg.appendChild(svgEl("rect", { x: rootX, y: rootY - 22, width: 96, height: 44, rx: 6, fill: "#1E293B" }));
    svg.appendChild(svgEl("text", { x: rootX + 48, y: rootY - 3, "text-anchor": "middle", fill: "#FFFFFF", "font-size": 10, "font-weight": 600 }, truncateLabel(opts.measureName || "Total", 12)));
    svg.appendChild(svgEl("text", { x: rootX + 48, y: rootY + 13, "text-anchor": "middle", fill: "#93C5FD", "font-size": 10 }, formatCompact(total)));

    const rightX = Math.max(170, width - 150);
    const rowH = (height - 24) / Math.max(1, items.length);
    items.forEach((d, idx) => {
      const ty = 12 + idx * rowH + rowH / 2;
      const strokeW = Math.max(2, (Math.abs(d.value) / total) * 18);
      const color = PALETTE[idx % PALETTE.length];
      svg.appendChild(
        svgEl("path", {
          d: `M ${rootX + 96} ${rootY} C ${rootX + 150} ${rootY}, ${rightX - 50} ${ty}, ${rightX} ${ty}`,
          fill: "none",
          stroke: color,
          "stroke-opacity": 0.45,
          "stroke-width": strokeW,
        })
      );
      const node = svgEl("rect", { x: rightX, y: ty - 11, width: 128, height: 22, rx: 4, fill: color });
      attachInteractive(node, d, opts, `${((Math.abs(d.value) / total) * 100).toFixed(1)}%`);
      svg.appendChild(node);
      svg.appendChild(
        svgEl("text", { x: rightX + 8, y: ty + 3.5, fill: "#FFFFFF", "font-size": 9.5, "font-weight": 600 }, `${truncateLabel(d.label, 11)} · ${formatCompact(d.value)}`)
      );
    });
    return;
  }

  // heatmap, word_cloud, bump, kpi_spark, kpi_cards, table -> clean card / grid layout
  const items = data.slice(0, 12);
  const cols = Math.min(3, Math.max(1, Math.floor(width / 160)));
  const rows = Math.ceil(items.length / cols);
  const cardW = (width - 24) / cols;
  const cardH = Math.min(64, (height - 20) / Math.max(1, rows));
  const maxV = Math.max(1, ...items.map((d) => Math.abs(d.value)));

  items.forEach((d, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = 12 + col * cardW;
    const y = 10 + row * cardH;
    const ratio = Math.abs(d.value) / maxV;
    const rect = svgEl("rect", {
      x: x + 3,
      y: y + 3,
      width: Math.max(20, cardW - 6),
      height: Math.max(24, cardH - 6),
      rx: 6,
      fill: chartType === "heatmap" ? `rgba(37, 99, 235, ${(0.18 + ratio * 0.72).toFixed(2)})` : "rgba(148, 163, 184, 0.14)",
      stroke: "rgba(148, 163, 184, 0.3)",
    });
    attachInteractive(rect, d, opts);
    svg.appendChild(rect);
    const textFill = chartType === "heatmap" && ratio > 0.55 ? "#FFFFFF" : LABEL_TEXT;
    svg.appendChild(svgEl("text", { x: x + 11, y: y + 20, fill: textFill, "font-size": 10 }, truncateLabel(d.label, 16)));
    svg.appendChild(svgEl("text", { x: x + 11, y: y + 37, fill: textFill, "font-size": 13, "font-weight": 700 }, formatCompact(d.value)));
  });
}

export function renderDocDashChart(root: HTMLElement, opts: RenderOptions): void {
  root.innerHTML = "";
  const w = Math.max(140, Math.floor(opts.width));
  const h = Math.max(100, Math.floor(opts.height));
  const svg = svgEl("svg", {
    class: "docdash-pbi-svg",
    viewBox: `0 0 ${w} ${h}`,
    width: w,
    height: h,
  });

  const t = opts.chartType || "bar";
  if (t === "bar" || t === "combo" || t === "ribbon" || t === "histogram" || t === "box_plot") {
    renderColumnLike(svg, opts);
  } else if (t === "horizontal_bar" || t === "stacked_100" || t === "butterfly") {
    renderHorizontalBar(svg, opts);
  } else if (t === "line" || t === "area" || t === "step_line" || t === "control_band" || t === "stream") {
    renderLineLike(svg, opts);
  } else if (t === "pareto" || t === "waterfall") {
    renderParetoAndWaterfall(svg, opts);
  } else if (t === "lollipop" || t === "dot_plot" || t === "dumbbell" || t === "slope" || t === "bullet" || t === "scatter" || t === "gantt") {
    renderPointVariants(svg, opts);
  } else if (t === "pie" || t === "donut" || t === "semi_donut" || t === "nightingale" || t === "waffle" || t === "gauge" || t === "radar" || t === "sunburst") {
    renderCircularAndMosaic(svg, opts);
  } else {
    renderHierarchiesAndFlows(svg, opts);
  }

  root.appendChild(svg);
}
