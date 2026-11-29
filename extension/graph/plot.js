import { drawAxes } from "./axes.js";
import { dot, svg } from "./dom.js";
import { formatNumber, plainName } from "./format.js";
import { drawMarks } from "./marks.js";
import { frame } from "./scale.js";

const SAMPLES_PER_PIXEL = 2;

function curvePath(fn, { x, y, sx, sy }, samples) {
  const clampMargin = (y.max - y.min) * 4;
  let d = "";
  let previous = null;
  for (let i = 0; i <= samples; i++) {
    const vx = x.min + ((x.max - x.min) * i) / samples;
    const vy = fn(vx);
    if (!Number.isFinite(vy)) {
      previous = null;
      continue;
    }
    const crossedAsymptote =
      previous !== null && ((previous > y.max && vy < y.min) || (previous < y.min && vy > y.max));
    const py = sy(Math.min(y.max + clampMargin, Math.max(y.min - clampMargin, vy)));
    d += `${previous === null || crossedAsymptote ? "M" : "L"}${sx(vx).toFixed(1)} ${py.toFixed(1)}`;
    previous = vy;
  }
  return d;
}

function describe(f, graph, curves, points) {
  const names = curves.map((curve) => plainName(curve.name)).join(" and ");
  const range = `${graph.variable} from ${formatNumber(f.x.min)} to ${formatNumber(f.x.max)}`;
  const marked = points.map((p) => `${p.label} (${formatNumber(p.x)}, ${formatNumber(p.y)})`);
  return `Graph of ${names} for ${range}.${marked.length > 0 ? ` Marked: ${marked.join("; ")}.` : ""}`;
}

export function drawPlot(chart, graph, curves, width, clipId) {
  const f = frame(graph, width);
  const { plot } = f;
  chart.setAttribute("viewBox", `0 0 ${width} ${f.height}`);
  chart.setAttribute("width", width);
  chart.setAttribute("height", f.height);
  chart.replaceChildren();

  const { grid, axes, labels } = drawAxes(f);

  const defs = svg("defs");
  const clip = svg("clipPath", { id: clipId });
  clip.append(
    svg("rect", { x: plot.left, y: plot.top - 1, width: plot.right - plot.left, height: plot.bottom - plot.top + 2 }),
  );
  defs.append(clip);
  const guides = svg("g", { class: "guide", "clip-path": `url(#${clipId})` });
  const paths = svg("g", { "clip-path": `url(#${clipId})` });
  const samples = Math.ceil((plot.right - plot.left) * SAMPLES_PER_PIXEL);
  for (const curve of curves) {
    const path = svg("path", { class: "curve", d: curvePath(curve.fn, f, samples) });
    path.style.stroke = curve.color;
    paths.append(path);
  }

  const marks = svg("g", { class: "marks" });
  const hover = svg("g", { class: "hover", visibility: "hidden" });
  const crosshair = svg("line", { class: "crosshair", y1: plot.top, y2: plot.bottom });
  const dots = curves.map((curve) => dot(curve.color));
  hover.append(crosshair, ...dots);
  chart.append(defs, grid, axes, labels, guides, paths, marks, hover);

  // Marks go in last: placing their labels measures text, which needs the chart in the page.
  const { points, marked } = drawMarks(f, graph, curves, { guides, marks, tickLabels: labels });
  chart.setAttribute("aria-label", describe(f, graph, curves, points));
  return { ...f, hover, crosshair, dots, marked };
}
