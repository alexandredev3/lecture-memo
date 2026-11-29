import { dot, svg } from "./dom.js";
import { formatNumber, plainName } from "./format.js";
import { boxesOf, labelPlacer } from "./labels.js";
import { crisp } from "./scale.js";

function drawLines(f, graph, guides, place) {
  const { plot, sx, sy } = f;
  const marked = [];
  for (const line of graph.lines) {
    const vertical = line.direction === "vertical";
    const text = `${line.label} (${vertical ? graph.variable : "y"} = ${formatNumber(line.at)})`.trim();
    if (vertical) {
      const px = crisp(sx(line.at));
      guides.append(svg("line", { x1: px, x2: px, y1: plot.top, y2: plot.bottom }));
      place(text, px, plot.top + 11, [
        { dx: 5, dy: 0, anchor: "start" },
        { dx: -5, dy: 0, anchor: "end" },
        { dx: 5, dy: plot.bottom - plot.top - 16, anchor: "start" },
      ]);
      marked.push(line.at);
    } else {
      const py = crisp(sy(line.at));
      guides.append(svg("line", { x1: plot.left, x2: plot.right, y1: py, y2: py }));
      place(text, plot.right, py, [
        { dx: -4, dy: -6, anchor: "end" },
        { dx: -4, dy: 15, anchor: "end" },
        { dx: plot.left - plot.right + 4, dy: -6, anchor: "start" },
      ]);
    }
  }
  return marked;
}

function drawDots(f, graph, curves, layer, taken) {
  const points = [];
  for (const point of graph.points) {
    const curve = curves.find((c) => c.index === point.curve - 1);
    const vy = curve?.fn(point.x);
    if (!curve || !f.visible(vy)) continue;
    const px = f.sx(point.x);
    const py = f.sy(vy);
    layer.append(dot(curve.color, { cx: px, cy: py }));
    taken.push({ left: px - 6, right: px + 6, top: py - 6, bottom: py + 6 });
    points.push({ ...point, y: vy, px, py });
  }
  return points;
}

function labelDots(points, place) {
  for (const { x, y, label, px, py } of points) {
    const coordinates = `(${formatNumber(x)}, ${formatNumber(y)})`;
    place(label ? `${label} ${coordinates}` : coordinates, px, py, [
      { dx: 9, dy: -8, anchor: "start" },
      { dx: -9, dy: -8, anchor: "end" },
      { dx: 9, dy: 17, anchor: "start" },
      { dx: -9, dy: 17, anchor: "end" },
      { dx: 0, dy: -12, anchor: "middle" },
      { dx: 0, dy: 21, anchor: "middle" },
    ]);
  }
}

function nameCurves(f, curves, place) {
  const { plot } = f;
  for (const curve of curves) {
    for (let px = plot.right - 4; px > plot.left; px -= 2) {
      const vy = curve.fn(f.xAt(px));
      if (!f.visible(vy)) continue;
      const spots = [
        { dx: -6, dy: -8, anchor: "end" },
        { dx: -6, dy: 16, anchor: "end" },
        { dx: -14, dy: -14, anchor: "end" },
      ];
      place(plainName(curve.name) || String(curve.index + 1), px, f.sy(vy), spots, { dropIfCrowded: true });
      break;
    }
  }
}

export function drawMarks(f, graph, curves, { guides, marks, tickLabels }) {
  const taken = boxesOf(tickLabels);
  const place = labelPlacer(marks, f, taken);
  const lineXs = drawLines(f, graph, guides, place);
  const points = drawDots(f, graph, curves, marks, taken);
  labelDots(points, place);
  if (curves.length > 1) nameCurves(f, curves, place);
  return { points, marked: [...lineXs, ...points.map((point) => point.x)] };
}
