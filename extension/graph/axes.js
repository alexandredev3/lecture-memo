import { svg, svgText } from "./dom.js";
import { formatNumber } from "./format.js";
import { crisp, decimalsOf, niceStep, ticks } from "./scale.js";

export function drawAxes(f) {
  const { x, y, plot, sx, sy } = f;
  const xStep = niceStep(x.max - x.min, Math.floor((plot.right - plot.left) / 64));
  const yStep = niceStep(y.max - y.min, Math.floor((plot.bottom - plot.top) / 40));
  const xTicks = ticks(x.min, x.max, xStep);
  const yTicks = ticks(y.min, y.max, yStep);
  const axisY = sy(Math.min(y.max, Math.max(y.min, 0)));
  const axisX = sx(Math.min(x.max, Math.max(x.min, 0)));

  const grid = svg("g", { class: "grid" });
  for (const t of xTicks) {
    grid.append(svg("line", { x1: crisp(sx(t)), x2: crisp(sx(t)), y1: plot.top, y2: plot.bottom }));
  }
  for (const t of yTicks) {
    grid.append(svg("line", { x1: plot.left, x2: plot.right, y1: crisp(sy(t)), y2: crisp(sy(t)) }));
  }

  const axes = svg("g", { class: "axis" });
  axes.append(
    svg("line", { x1: plot.left, x2: plot.right, y1: crisp(axisY), y2: crisp(axisY) }),
    svg("line", { x1: crisp(axisX), x2: crisp(axisX), y1: plot.top, y2: plot.bottom }),
  );

  const labels = svg("g", { class: "ticks" });
  for (const t of xTicks) {
    if (Math.abs(sx(t) - axisX) < 1) continue;
    labels.append(svgText(formatNumber(t, decimalsOf(xStep)), { x: sx(t), y: axisY + 15, "text-anchor": "middle" }));
  }
  for (const t of yTicks) {
    if (Math.abs(sy(t) - axisY) < 1) continue;
    labels.append(svgText(formatNumber(t, decimalsOf(yStep)), { x: axisX - 6, y: sy(t) + 4, "text-anchor": "end" }));
  }
  if (x.min <= 0 && x.max >= 0 && y.min <= 0 && y.max >= 0) {
    labels.append(svgText("0", { x: axisX - 6, y: axisY + 15, "text-anchor": "end" }));
  }
  if (x.label) {
    const titleY = axisY - 7 < plot.top + 4 ? axisY + 28 : axisY - 7;
    labels.append(svgText(x.label, { class: "axis-title", x: plot.right, y: titleY, "text-anchor": "end" }));
  }
  if (y.label) {
    const nearRight = axisX > plot.right - 60;
    labels.append(
      svgText(y.label, {
        class: "axis-title",
        x: nearRight ? axisX - 7 : axisX + 7,
        y: plot.top + 10,
        "text-anchor": nearRight ? "end" : "start",
      }),
    );
  }
  return { grid, axes, labels };
}
