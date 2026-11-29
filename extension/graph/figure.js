import { mathText, renderMath } from "../math.js";
import { html, swatch } from "./dom.js";
import { compileFunction } from "./latex-function.js";
import { plotArea } from "./plot-area.js";

const CURVE_COLORS = ["var(--plot-1)", "var(--plot-2)", "var(--plot-3)"];

export function graphFigure(graph) {
  const curves = graph.curves.slice(0, CURVE_COLORS.length).map((curve, index) => {
    let fn = null;
    try {
      fn = compileFunction(curve.latex, graph.variable);
    } catch (error) {
      console.warn(`Couldn't draw ${JSON.stringify(curve.latex)}: ${error.message}`);
    }
    return { ...curve, index, fn, name: curve.label || "y", color: CURVE_COLORS[index] };
  });
  const drawn = curves.filter((curve) => curve.fn);

  const legend = html(
    "ul",
    "graph-legend",
    ...curves.map((curve) => {
      const item = html("li", "", renderMath(`${curve.name} = ${curve.latex}`));
      if (curve.fn && drawn.length > 1) item.prepend(swatch(curve.color));
      return item;
    }),
  );

  const figure = html("figure", "graph");
  if (drawn.length > 0) figure.append(plotArea(graph, drawn));
  figure.append(legend);
  if (graph.caption) figure.append(html("figcaption", "", ...mathText(graph.caption)));
  return figure;
}
