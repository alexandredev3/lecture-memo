import { svgText } from "./dom.js";

const SHIFT = { start: 0, middle: 0.5, end: 1 };

const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

export function boxesOf(layer) {
  return [...layer.children].map((node) => {
    const box = node.getBBox();
    return { left: box.x, right: box.x + box.width, top: box.y, bottom: box.y + box.height };
  });
}

export function labelPlacer(layer, { width, height }, taken) {
  return function place(content, px, py, spots, { dropIfCrowded = false } = {}) {
    const text = svgText(content, { class: "mark" });
    layer.append(text);
    const w = text.getComputedTextLength();
    const boxes = spots.map(({ dx, dy, anchor }) => {
      const left = px + dx - w * SHIFT[anchor];
      return { dx, dy, anchor, left, right: left + w, top: py + dy - 11, bottom: py + dy + 3 };
    });
    const inside = boxes.filter((b) => b.left >= 2 && b.right <= width - 2 && b.top >= 0 && b.bottom <= height);
    const free = inside.find((b) => !taken.some((t) => overlaps(t, b)));
    const spot = free ?? (dropIfCrowded ? null : (inside[0] ?? boxes[0]));
    if (!spot) {
      text.remove();
      return;
    }
    text.setAttribute("x", px + spot.dx);
    text.setAttribute("y", py + spot.dy);
    text.setAttribute("text-anchor", spot.anchor);
    taken.push(spot);
  };
}
