const SPACING_AND_SIZING_COMMANDS = new Set([
  ",",
  ":",
  ";",
  "!",
  " ",
  "quad",
  "qquad",
  "displaystyle",
  "left",
  "right",
  "big",
  "Big",
  "bigg",
  "Bigg",
  "bigl",
  "bigr",
  "Bigl",
  "Bigr",
  "biggl",
  "biggr",
  "Biggl",
  "Biggr",
]);

const BARS = new Set(["vert", "lvert", "rvert"]);
const UNICODE = { "−": "-", "·": "*", "×": "*" };

const command = (value) => ({ type: "command", value });
const char = (value) => ({ type: "char", value });

export function tokenize(latex) {
  const tokens = [];
  let i = 0;
  while (i < latex.length) {
    const ch = latex[i];
    if (ch === "\\") {
      const name = /^[a-zA-Z]+/.exec(latex.slice(i + 1))?.[0] ?? latex[i + 1];
      if (name === undefined) throw new Error("The formula ends with a backslash.");
      i += 1 + name.length;
      if (BARS.has(name)) tokens.push(char("|"));
      else if (!SPACING_AND_SIZING_COMMANDS.has(name)) tokens.push(command(name));
    } else {
      i++;
      if (ch === "π") tokens.push(command("pi"));
      else if (!/\s|~/.test(ch)) tokens.push(char(UNICODE[ch] ?? ch));
    }
  }
  return tokens;
}

export const isDigit = (token) => token?.type === "char" && /^\d$/.test(token.value);

export const describe = (token) => (token.type === "command" ? `\\${token.value}` : token.value);
