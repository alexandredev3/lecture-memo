import { svg } from "./dom.js";
import { CURVE_COLORS, compileCurves } from "./figure.js";
import { drawPlot } from "./plot.js";

const WIDTH = 600;
const MARGIN = 12;
const SCALE = 2;

// A picture of the SVG doesn't see the page's stylesheets, so these are copied onto each element.
const STYLES = [
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "paint-order",
  "font-family",
  "font-size",
  "font-weight",
  "font-variant-numeric",
];

let host = null;

/**
 * Where graphs are drawn before they're turned into pictures: in the page, since placing labels
 * measures text, but out of sight. Light colors whatever the theme, because the picture can't
 * follow Anki's night mode.
 */
function pictureHost() {
  if (!host) {
    host = document.createElement("div");
    host.className = "graph light-theme";
    host.setAttribute("aria-hidden", "true");
    Object.assign(host.style, { position: "fixed", top: "0", left: "-10000px", width: `${WIDTH}px` });
  }
  if (!host.isConnected) document.body.append(host);
  return host;
}

/** The curve colors the pictures use, by curve, for the legend that goes next to them. */
export function curvePalette() {
  const style = getComputedStyle(pictureHost());
  // "var(--plot-1)" names the custom property "--plot-1".
  return CURVE_COLORS.map((color) => style.getPropertyValue(color.slice(4, -1)).trim());
}

function inlineStyles(root) {
  for (const node of [root, ...root.querySelectorAll("*")]) {
    const computed = getComputedStyle(node);
    node.setAttribute("style", STYLES.map((name) => `${name}: ${computed.getPropertyValue(name)}`).join("; "));
  }
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(",") + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function rasterize(markup, width, height, background) {
  const url = URL.createObjectURL(new Blob([markup], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = (width + 2 * MARGIN) * SCALE;
    canvas.height = (height + 2 * MARGIN) * SCALE;
    const context = canvas.getContext("2d");
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, MARGIN * SCALE, MARGIN * SCALE, width * SCALE, height * SCALE);
    const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("The canvas couldn't make a PNG");
    return toBase64(png);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Draws the graph on a canvas and returns it as a base64 PNG, with the text a screen reader
 * would read for it. Returns null when none of its curves can be drawn.
 */
export async function graphPicture(graph) {
  const curves = compileCurves(graph).filter((curve) => curve.fn);
  if (curves.length === 0) return null;
  const area = pictureHost();
  const chart = svg("svg");
  area.replaceChildren(chart);
  try {
    const layout = drawPlot(chart, graph, curves, WIDTH, "graph-picture-clip");
    layout.hover.remove();
    inlineStyles(chart);
    const alt = chart.getAttribute("aria-label") ?? "";
    const markup = new XMLSerializer().serializeToString(chart);
    const background = getComputedStyle(area).getPropertyValue("--surface").trim();
    return { png: await rasterize(markup, layout.width, layout.height, background), alt };
  } finally {
    area.replaceChildren();
  }
}
