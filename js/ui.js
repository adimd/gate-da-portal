// Small DOM helpers shared by every page.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Question text: lines indented by 4 spaces are code and shown in a code box.
export function richText(text) {
  const lines = String(text ?? "").split("\n");
  let html = "", code = [];
  const flush = () => {
    if (code.length) html += `<pre class="code">${esc(code.join("\n"))}</pre>`;
    code = [];
  };
  let para = [];
  const flushPara = () => {
    if (para.length) html += `<p>${para.map(esc).join("<br>")}</p>`;
    para = [];
  };
  for (const ln of lines) {
    if (ln.startsWith("    ")) { flushPara(); code.push(ln.slice(4)); }
    else { flush(); para.push(ln); }
  }
  flush(); flushPara();
  return html;
}

export function toast(msg, kind = "info", ms = 3500) {
  let box = $("#toasts");
  if (!box) {
    box = document.createElement("div");
    box.id = "toasts";
    document.body.appendChild(box);
  }
  const t = document.createElement("div");
  t.className = `toast toast-${kind}`;
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

// Modal dialog. buttons: [{label, cls, value}] -> resolves with the value clicked.
export function modal(title, bodyHTML, buttons = [{ label: "OK", cls: "btn-primary", value: true }]) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "modal-wrap";
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">${esc(title)}</div>
      <div class="modal-body">${bodyHTML}</div>
      <div class="modal-foot">${buttons.map((b, i) => `<button class="btn ${b.cls || ""}" data-i="${i}">${esc(b.label)}</button>`).join("")}</div>
    </div>`;
    document.body.appendChild(wrap);
    wrap.addEventListener("click", (e) => {
      const i = e.target.closest("button[data-i]")?.dataset.i;
      if (i == null) return;
      const v = buttons[+i].value;
      const form = wrap.querySelector("form");
      const data = form ? Object.fromEntries(new FormData(form)) : null;
      wrap.remove();
      resolve(data && v ? { value: v, data } : v);
    });
  });
}

export const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";
export const fmtDateTime = (iso) => iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
export const pct = (x) => x == null || Number.isNaN(x) ? "–" : `${Math.round(x * 100)}%`;
export const fmtMarks = (x) => (Math.round(x * 100) / 100).toString();
export function fmtDuration(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}
export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
