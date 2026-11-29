const PAD = { top: 14, right: 14, bottom: 24, left: 40 };

export function frame(graph, width) {
  const { x_axis: x, y_axis: y } = graph;
  const height = Math.round(Math.min(340, Math.max(200, width * 0.62)));
  const plot = { left: PAD.left, right: width - PAD.right, top: PAD.top, bottom: height - PAD.bottom };
  return {
    x,
    y,
    width,
    height,
    plot,
    sx: (v) => plot.left + ((v - x.min) / (x.max - x.min)) * (plot.right - plot.left),
    sy: (v) => plot.bottom - ((v - y.min) / (y.max - y.min)) * (plot.bottom - plot.top),
    xAt: (px) => x.min + ((px - plot.left) / (plot.right - plot.left)) * (x.max - x.min),
    visible: (v) => Number.isFinite(v) && v >= y.min && v <= y.max,
  };
}

export function niceStep(span, count) {
  const raw = span / Math.max(1, count);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / magnitude;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * magnitude;
}

export const decimalsOf = (step) => Math.max(0, -Math.floor(Math.log10(step) + 1e-9));

export function ticks(min, max, step) {
  const values = [];
  for (let k = Math.ceil(min / step - 1e-9); k * step <= max + step * 1e-9; k++) values.push(k * step);
  return values;
}

/** Puts a 1px line on a pixel row or column instead of across two, so it stays sharp. */
export const crisp = (value) => Math.round(value) + 0.5;
