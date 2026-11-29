import { renderMath } from "../math.js";
import { html, svg, swatch } from "./dom.js";
import { formatNumber } from "./format.js";
import { drawPlot } from "./plot.js";
import { niceStep } from "./scale.js";

const READOUT_STEP_PX = 4;
let nextClipId = 0;

const redraws = new WeakMap();
const resizes = new ResizeObserver((entries) => {
  for (const entry of entries) redraws.get(entry.target)?.(Math.round(entry.contentRect.width));
});

export function plotArea(graph, curves) {
  const area = html("div", "graph-plot");
  const chart = svg("svg", { role: "img", tabindex: 0 });
  const position = html("div", "readout-x");
  const values = curves.map(() => html("strong"));
  const readout = html(
    "div",
    "graph-readout",
    position,
    ...curves.map((curve, i) => html("div", "readout-row", swatch(curve.color), values[i], renderMath(curve.name))),
  );
  readout.hidden = true;
  area.append(chart, readout);

  const clipId = `graph-clip-${nextClipId++}`;
  const { x_axis: x } = graph;
  let layout = null;
  let current = null;
  let drawnWidth = 0;
  redraws.set(area, (width) => {
    if (width < 120 || width === drawnWidth) return;
    drawnWidth = width;
    layout = drawPlot(chart, graph, curves, width, clipId);
    if (current !== null && !readout.hidden) showAt(current);
  });
  resizes.observe(area);

  const fine = () => niceStep(x.max - x.min, (layout.plot.right - layout.plot.left) / READOUT_STEP_PX);
  const rounded = (vx) => Math.round(vx / fine()) * fine();

  function showAt(vx) {
    if (!layout) return;
    current = Math.min(x.max, Math.max(x.min, vx));
    const px = layout.sx(current);
    layout.crosshair.setAttribute("x1", px);
    layout.crosshair.setAttribute("x2", px);
    curves.forEach((curve, i) => {
      const vy = curve.fn(current);
      const dot = layout.dots[i];
      dot.setAttribute("visibility", layout.visible(vy) ? "visible" : "hidden");
      if (layout.visible(vy)) {
        dot.setAttribute("cx", px);
        dot.setAttribute("cy", layout.sy(vy));
      }
      values[i].textContent = Number.isFinite(vy) ? formatNumber(vy) : "undefined";
    });
    position.textContent = `${graph.variable} = ${formatNumber(current)}`;
    layout.hover.setAttribute("visibility", "visible");
    readout.hidden = false;
    const readoutOnLeft = px > layout.width / 2;
    readout.style.left = readoutOnLeft ? "" : `${px + 12}px`;
    readout.style.right = readoutOnLeft ? `${layout.width - px + 12}px` : "";
    readout.style.top = `${layout.plot.top}px`;
  }

  function hide() {
    layout?.hover.setAttribute("visibility", "hidden");
    readout.hidden = true;
  }

  function fromPointer(event) {
    if (!layout) return;
    const rect = chart.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * layout.width;
    if (px < layout.plot.left || px > layout.plot.right) return;
    const snapped = layout.marked.find((vx) => Math.abs(layout.sx(vx) - px) <= 6);
    showAt(snapped ?? rounded(layout.xAt(px)));
  }

  const isKeyboardFocus = () => chart.matches(":focus-visible");

  chart.addEventListener("pointermove", fromPointer);
  chart.addEventListener("pointerdown", fromPointer);
  chart.addEventListener("pointerleave", () => isKeyboardFocus() || hide());
  chart.addEventListener("focus", () => {
    if (isKeyboardFocus()) showAt(current ?? layout?.marked[0] ?? (x.min + x.max) / 2);
  });
  chart.addEventListener("blur", hide);
  chart.addEventListener("keydown", (event) => {
    if (!layout || current === null) return;
    const step = niceStep(x.max - x.min, 50) * (event.shiftKey ? 5 : 1);
    const moves = { ArrowLeft: current - step, ArrowRight: current + step, Home: x.min, End: x.max };
    if (!(event.key in moves)) return;
    event.preventDefault();
    showAt(rounded(moves[event.key]));
  });
  return area;
}
