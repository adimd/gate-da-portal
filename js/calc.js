// On-screen scientific calculator, like the virtual calculator in the GATE exam.
// Expressions are evaluated by a small parser (no eval).
import { esc } from "./ui.js";

const FUN = {
  sin: (x, d) => Math.sin(d ? x * Math.PI / 180 : x),
  cos: (x, d) => Math.cos(d ? x * Math.PI / 180 : x),
  tan: (x, d) => Math.tan(d ? x * Math.PI / 180 : x),
  asin: (x, d) => Math.asin(x) * (d ? 180 / Math.PI : 1),
  acos: (x, d) => Math.acos(x) * (d ? 180 / Math.PI : 1),
  atan: (x, d) => Math.atan(x) * (d ? 180 / Math.PI : 1),
  ln: (x) => Math.log(x), log: (x) => Math.log10(x), sqrt: (x) => Math.sqrt(x),
  exp: (x) => Math.exp(x), abs: (x) => Math.abs(x),
};
function fact(n) {
  if (n < 0 || !Number.isInteger(n) || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

export function evaluate(src, degrees = true, ans = 0) {
  const s = src.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/π/g, "pi").replace(/\s+/g, "");
  let i = 0;
  const peek = () => s[i];
  const eat = (c) => { if (s[i] === c) { i++; return true; } return false; };
  function expr() {
    let v = term();
    for (;;) {
      if (eat("+")) v += term();
      else if (eat("-")) v -= term();
      else return v;
    }
  }
  function term() {
    let v = unary();
    for (;;) {
      if (eat("*")) v *= unary();
      else if (eat("/")) v /= unary();
      else if (s.startsWith("mod", i)) { i += 3; const b = unary(); v = ((v % b) + b) % b; }
      else if (peek() && /[0-9a-z(.]/.test(peek())) v *= power(); // implicit multiply: 2pi, 3(4)
      else return v;
    }
  }
  function unary() {
    if (eat("-")) return -unary();
    if (eat("+")) return unary();
    return power();
  }
  function power() {
    const b = postfix();
    if (eat("^")) return Math.pow(b, unary());
    return b;
  }
  function postfix() {
    let v = primary();
    while (eat("!")) v = fact(v);
    return v;
  }
  function primary() {
    if (eat("(")) { const v = expr(); eat(")"); return v; }
    const m = /^[0-9]*\.?[0-9]+(e[-+]?[0-9]+)?/.exec(s.slice(i));
    if (m) { i += m[0].length; return parseFloat(m[0]); }
    const w = /^[a-z]+/.exec(s.slice(i));
    if (w) {
      const name = w[0];
      i += name.length;
      if (name === "pi") return Math.PI;
      if (name === "e") return Math.E;
      if (name === "ans") return ans;
      if (FUN[name]) {
        const arg = eat("(") ? (() => { const v = expr(); eat(")"); return v; })() : power();
        return FUN[name](arg, degrees);
      }
      throw new Error("Unknown: " + name);
    }
    throw new Error("Syntax error");
  }
  const v = expr();
  if (i < s.length) throw new Error("Syntax error");
  return v;
}

let win = null;
export function openCalculator() {
  if (win) { win.style.display = win.style.display === "none" ? "" : "none"; return; }
  win = document.createElement("div");
  win.className = "calc";
  const keys = [
    ["sin(", "cos(", "tan(", "ln(", "log(", "C"],
    ["asin(", "acos(", "atan(", "exp(", "sqrt(", "←"],
    ["(", ")", "^", "!", "mod", "÷"],
    ["7", "8", "9", "π", "e", "×"],
    ["4", "5", "6", "abs(", "Ans", "−"],
    ["1", "2", "3", "x²", "1/x", "+"],
    ["0", ".", "±", "EXP", "=", "="],
  ];
  win.innerHTML = `<div class="calc-head"><span>Scientific Calculator</span>
      <button class="calc-x" aria-label="Close calculator">×</button></div>
    <div class="calc-screen"><div class="calc-expr" aria-live="polite"></div><input class="calc-out" value="0" aria-label="Calculator display"></div>
    <div class="calc-mode"><label><input type="radio" name="calcdeg" value="deg" checked> Deg</label>
      <label><input type="radio" name="calcdeg" value="rad"> Rad</label></div>
    <div class="calc-keys">${keys.flat().map((k, idx) => idx === 41 ? "" :
      `<button data-k="${esc(k)}" class="${k === "=" ? "eq" : /^[0-9.]$/.test(k) ? "num" : ""}">${esc(k.length > 1 ? k.replace("(", "") : k)}</button>`).join("")}</div>`;
  document.body.appendChild(win);
  const out = win.querySelector(".calc-out"), exprEl = win.querySelector(".calc-expr");
  let expr = "", ans = 0, justDone = false;
  const show = () => { out.value = expr || "0"; };
  win.addEventListener("click", (e) => {
    const k = e.target.closest("button[data-k]")?.dataset.k;
    if (k == null) return;
    const deg = win.querySelector("input[name=calcdeg]:checked").value === "deg";
    if (justDone && /^[0-9.(πe]|^[a-z]/.test(k) && k !== "e") { expr = ""; }
    justDone = false;
    if (k === "C") { expr = ""; exprEl.textContent = ""; }
    else if (k === "←") expr = expr.slice(0, -1);
    else if (k === "=") {
      try {
        const v = evaluate(expr, deg, ans);
        exprEl.textContent = expr + " =";
        ans = v;
        expr = Number.isFinite(v) ? String(+v.toPrecision(12)) : "Math Error";
        justDone = true;
      } catch (err) { exprEl.textContent = err.message; }
    }
    else if (k === "x²") expr += "^2";
    else if (k === "1/x") expr = `1/(${expr || "0"})`;
    else if (k === "±") expr = expr ? `-(${expr})` : "-";
    else if (k === "EXP") expr += "e";
    else if (k === "Ans") expr += "ans";
    else if (k === "mod") expr += " mod ";
    else expr += k;
    show();
  });
  win.querySelector(".calc-x").onclick = () => { win.style.display = "none"; };
  // drag by the title bar
  const head = win.querySelector(".calc-head");
  head.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const r = win.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => { win.style.left = ev.clientX - dx + "px"; win.style.top = ev.clientY - dy + "px"; win.style.right = "auto"; };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  });
}
export function closeCalculator() { if (win) { win.remove(); win = null; } }
