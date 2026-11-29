export function formatNumber(value, decimals = 2) {
  const rounded = Number(value.toFixed(decimals));
  return rounded === 0 ? "0" : String(rounded).replace("-", "−");
}

export function plainName(latex) {
  return latex
    .replace(/\\[a-zA-Z]+/g, "")
    .replace(/[{}_^\\]/g, "")
    .trim();
}
