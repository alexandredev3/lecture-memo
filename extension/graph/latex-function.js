import { describe, isDigit, tokenize } from "./latex-tokens.js";

const FUNCTIONS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  sec: (v) => 1 / Math.cos(v),
  csc: (v) => 1 / Math.sin(v),
  cot: (v) => 1 / Math.tan(v),
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  ln: Math.log,
  exp: Math.exp,
};

const LOCALIZED_FUNCTION_NAMES = {
  sen: "sin",
  tg: "tan",
  cotg: "cot",
  cossec: "csc",
  cosec: "csc",
  arcsen: "arcsin",
  arctg: "arctan",
  senh: "sinh",
  tgh: "tanh",
};

const MAX_LENGTH = 300;
const MAX_DEPTH = 40;
const TOP_LEVEL = null;
const VARIABLE_UNSET = Number.NaN;

export const isGraphVariable = (variable) => /^[a-zA-Z]$/.test(variable) && variable !== "e";

const barOpensAbsoluteValue = (close) => close !== "|";

const oddRoot = (value, degree) => Math.sign(value) * Math.pow(Math.abs(value), 1 / degree);

class Parser {
  constructor(tokens, variable) {
    this.tokens = tokens;
    this.variable = variable;
    this.i = 0;
    this.depth = 0;
  }

  peek(offset = 0) {
    return this.tokens[this.i + offset];
  }

  isChar(value, offset = 0) {
    const token = this.peek(offset);
    return token?.type === "char" && token.value === value;
  }

  isCommand(value) {
    const token = this.peek();
    return token?.type === "command" && token.value === value;
  }

  expect(value) {
    if (!this.isChar(value)) {
      const found = this.peek();
      throw new Error(found ? `Expected "${value}" but found "${describe(found)}".` : `Missing "${value}".`);
    }
    this.i++;
  }

  expression(close) {
    if (++this.depth > MAX_DEPTH) throw new Error("The formula is nested too deeply.");
    let left = this.signedProduct(close);
    while (this.isChar("+") || this.isChar("-")) {
      const plus = this.tokens[this.i++].value === "+";
      const a = left;
      const b = this.signedProduct(close);
      left = plus ? (x) => a(x) + b(x) : (x) => a(x) - b(x);
    }
    this.depth--;
    return left;
  }

  signedProduct(close) {
    if (this.isChar("+")) {
      this.i++;
      return this.signedProduct(close);
    }
    if (this.isChar("-")) {
      this.i++;
      const a = this.signedProduct(close);
      return (x) => -a(x);
    }
    return this.product(close);
  }

  product(close) {
    let left = this.power();
    let afterDivision = false;
    for (;;) {
      let op;
      if (this.isChar("*") || this.isCommand("cdot") || this.isCommand("times")) op = "*";
      else if (this.isChar("/") || this.isCommand("div")) op = "/";
      else if (this.startsFactor(close)) op = "implicit";
      else return left;

      let right;
      if (op === "implicit") {
        if (afterDivision) throw new Error("Write a division followed by a product with \\frac.");
        if (isDigit(this.peek())) throw new Error("A number right after another factor is ambiguous. Use \\cdot.");
        right = this.power();
      } else {
        this.i++;
        afterDivision = op === "/";
        right = this.isChar("-") ? this.negatedPower() : this.power();
      }
      const a = left;
      const b = right;
      left = op === "/" ? (x) => a(x) / b(x) : (x) => a(x) * b(x);
    }
  }

  negatedPower() {
    this.i++;
    const a = this.power();
    return (x) => -a(x);
  }

  startsFactor(close) {
    const token = this.peek();
    if (!token) return false;
    if (token.type === "char") {
      return token.value === "|" ? barOpensAbsoluteValue(close) : /^[0-9a-zA-Z({[]$/.test(token.value);
    }
    return (
      Object.hasOwn(FUNCTIONS, token.value) ||
      ["pi", "frac", "dfrac", "tfrac", "sqrt", "log", "operatorname", "mathrm"].includes(token.value)
    );
  }

  power() {
    const base = this.primary();
    if (this.isChar("_")) throw new Error("Subscripts can't be drawn.");
    if (!this.isChar("^")) return base;
    this.i++;
    const exponent = this.argument();
    if (this.isChar("^")) throw new Error("Double superscript. Put braces around the exponent.");
    return (x) => Math.pow(base(x), exponent(x));
  }

  /** The argument of ^, _, \frac or \sqrt: a {group}, or the single token LaTeX takes without braces. */
  argument() {
    const token = this.tokens[this.i++];
    if (!token) throw new Error("The formula ends where an argument should be.");
    if (token.type === "char" && token.value === "{") return this.group("}");
    if (isDigit(token)) {
      const value = Number(token.value);
      return () => value;
    }
    if (token.type === "char" && /^[a-zA-Z]$/.test(token.value)) return this.letter(token.value);
    if (token.type === "command" && token.value === "pi") return () => Math.PI;
    throw new Error(`Put braces around "${describe(token)}".`);
  }

  group(close) {
    const inner = this.expression(close);
    this.expect(close);
    return inner;
  }

  primary() {
    const token = this.tokens[this.i++];
    if (!token) throw new Error("The formula ends too early.");
    if (token.type === "char") {
      const ch = token.value;
      if (/^[\d.]$/.test(ch)) return this.number(ch);
      if (/^[a-zA-Z]$/.test(ch)) return this.letter(ch);
      if (ch === "(") return this.group(")");
      if (ch === "[") return this.group("]");
      if (ch === "{") return this.group("}");
      if (ch === "|") {
        const inner = this.group("|");
        return (x) => Math.abs(inner(x));
      }
      throw new Error(`Unexpected "${ch}".`);
    }
    const name = token.value;
    if (name === "pi") return () => Math.PI;
    if (name === "frac" || name === "dfrac" || name === "tfrac") {
      const numerator = this.argument();
      const denominator = this.argument();
      return (x) => numerator(x) / denominator(x);
    }
    if (name === "sqrt") return this.root();
    if (name === "log") return this.log();
    if (name === "operatorname" || name === "mathrm") {
      const word = this.word();
      if (name === "mathrm" && word === "e") return () => Math.E;
      const fn = LOCALIZED_FUNCTION_NAMES[word] ?? word;
      if (fn === "log") return this.log();
      if (Object.hasOwn(FUNCTIONS, fn)) return this.apply(fn);
      throw new Error(`"${word}" isn't a function that can be drawn.`);
    }
    if (Object.hasOwn(FUNCTIONS, name)) return this.apply(name);
    throw new Error(`\\${name} can't be drawn.`);
  }

  number(first) {
    let text = first;
    for (;;) {
      if (isDigit(this.peek())) text += this.tokens[this.i++].value;
      else if (this.isChar(".") && !text.includes(".")) {
        text += ".";
        this.i++;
      } else if (this.isChar("{") && this.isChar(",", 1) && this.isChar("}", 2) && !text.includes(".")) {
        // 2{,}5 is how LaTeX writes a decimal comma.
        text += ".";
        this.i += 3;
      } else break;
    }
    const value = Number(text);
    if (!/\d/.test(text) || !Number.isFinite(value)) throw new Error(`"${text}" isn't a number.`);
    return () => value;
  }

  letter(ch) {
    if (ch === this.variable) return (x) => x;
    if (ch === "e") return () => Math.E;
    throw new Error(`"${ch}" isn't the graph's variable, so the curve can't be drawn.`);
  }

  word() {
    this.expect("{");
    let word = "";
    while (this.peek()?.type === "char" && /^[a-zA-Z]$/.test(this.peek().value)) word += this.tokens[this.i++].value;
    this.expect("}");
    return word;
  }

  apply(name) {
    const fn = FUNCTIONS[name];
    let exponent = null;
    if (this.isChar("^")) {
      this.i++;
      exponent = this.requireConstant(this.argument(), "The power of a function");
      if (exponent === -1) throw new Error(`Write \\arc… or 1/\\${name} instead of a power of -1.`);
    }
    if (!this.isChar("(")) throw new Error(`Put the argument of \\${name} in parentheses, like \\${name}(x).`);
    this.i++;
    const inner = this.group(")");
    if (exponent === null) return (x) => fn(inner(x));
    return (x) => Math.pow(fn(inner(x)), exponent);
  }

  log() {
    if (!this.isChar("_")) throw new Error("Write the base of the logarithm, like \\log_{10}(x), or use \\ln(x).");
    this.i++;
    const base = this.requireConstant(this.argument(), "The base of a logarithm");
    if (base <= 0 || base === 1) throw new Error("The base of a logarithm must be positive and not 1.");
    if (!this.isChar("(")) throw new Error("Put the argument of \\log in parentheses, like \\log_{2}(x).");
    this.i++;
    const inner = this.group(")");
    const lnBase = Math.log(base);
    return (x) => Math.log(inner(x)) / lnBase;
  }

  root() {
    let degree = null;
    if (this.isChar("[")) {
      this.i++;
      degree = this.requireConstant(this.group("]"), "The degree of a root");
      if (degree === 0) throw new Error("A root can't have degree 0.");
    }
    const radicand = this.argument();
    if (degree === null) return (x) => Math.sqrt(radicand(x));
    if (Number.isInteger(degree) && degree % 2 !== 0) return (x) => oddRoot(radicand(x), degree);
    return (x) => Math.pow(radicand(x), 1 / degree);
  }

  requireConstant(fn, what) {
    const value = fn(VARIABLE_UNSET);
    if (!Number.isFinite(value)) throw new Error(`${what} must be a number.`);
    return value;
  }
}

export function compileFunction(latex, variable = "x") {
  if (latex.length > MAX_LENGTH) throw new Error("The formula is too long.");
  if (!isGraphVariable(variable)) throw new Error(`"${variable}" can't be a graph's variable.`);
  const parser = new Parser(tokenize(latex), variable);
  if (parser.tokens.length === 0) throw new Error("The formula is empty.");
  const fn = parser.expression(TOP_LEVEL);
  const rest = parser.peek();
  if (rest) throw new Error(`Unexpected "${describe(rest)}".`);
  return fn;
}
