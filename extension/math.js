import temml from "./vendor/temml/temml.mjs";

// Temml refuses \class, \style and \includegraphics unless `trust` is set.
const UNTRUSTED_LATEX_OPTIONS = {
  throwOnError: true,
  maxSize: [10, 100],
  maxExpand: 300,
  wrap: "tex",
};

export function renderMath(latex, { display = false } = {}) {
  const node = document.createElement("span");
  node.className = display ? "math math-display" : "math";
  try {
    temml.render(latex, node, { ...UNTRUSTED_LATEX_OPTIONS, displayMode: display });
  } catch (error) {
    console.warn(`Couldn't render ${JSON.stringify(latex)}: ${error.message}`);
    node.className = "math-source";
    node.textContent = latex;
  }
  return node;
}

const PAREN_OR_BRACKET_MATH = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;

export function mathText(text) {
  const nodes = [];
  let last = 0;
  for (const match of text.matchAll(PAREN_OR_BRACKET_MATH)) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    nodes.push(match[1] === undefined ? renderMath(match[2], { display: true }) : renderMath(match[1]));
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}
