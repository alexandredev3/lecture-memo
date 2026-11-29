const SVG = "http://www.w3.org/2000/svg";

export function svg(tag, attributes = {}) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

export function svgText(content, attributes = {}) {
  const node = svg("text", attributes);
  node.textContent = content;
  return node;
}

export function dot(color, attributes = {}) {
  const node = svg("circle", { class: "point", r: 4.5, ...attributes });
  node.style.fill = color;
  return node;
}

export function html(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

export function swatch(color) {
  const node = html("span", "swatch");
  node.style.background = color;
  return node;
}
