// The exam screen, modelled on the GATE computer-based test interface:
// instructions page, timer, section tabs, question palette with the five GATE
// statuses, Save & Next / Mark for Review & Next / Clear Response, a virtual
// numeric keypad for NAT answers, an on-screen calculator, and a submit summary.
//
// As in the real exam, a choice is only recorded when you press "Save & Next" or
// "Mark for Review & Next". Jumping to another question from the palette without
// saving discards the unsaved choice.
import { bank } from "./bank.js";
import { CONFIG } from "./config.js";
import { $, $$, esc, richText, modal } from "./ui.js";
import { openCalculator, closeCalculator } from "./calc.js";

const KEY = (uid) => `gda_exam_${uid}`;
const ST = { nv: "Not Visited", na: "Not Answered", a: "Answered", mr: "Marked for Review", amr: "Answered & Marked for Review" };

let S = null;          // exam state
let ticker = null;
let onDone = null;

export function savedExam(uid) {
  try { return JSON.parse(localStorage.getItem(KEY(uid))); } catch (e) { return null; }
}
export function discardExam(uid) { localStorage.removeItem(KEY(uid)); }
const persist = () => { if (S) localStorage.setItem(KEY(S.user_id), JSON.stringify(S)); };

// spec: {id, user, title, mode, sections:[{name, ids}], minutes, config, assigned_test_id}
// Creates and stores a new exam; the portal then opens #/exam, which calls resumeExam.
export function createExam(spec) {
  const order = spec.sections.flatMap((s) => s.ids);
  S = {
    id: spec.id, user_id: spec.user.id, user_name: spec.user.name, title: spec.title, mode: spec.mode,
    config: spec.config || {}, assigned_test_id: spec.assigned_test_id || null,
    sections: spec.sections, order, minutes: spec.minutes,
    started: false, startedAt: null, endsAt: null, cur: 0,
    status: Object.fromEntries(order.map((id) => [id, "nv"])), saved: {}, draft: "",
    time: Object.fromEntries(order.map((id) => [id, 0])),
    visits: {}, changes: {}, first: {},
  };
  persist();
  S = null;
}
export function resumeExam(state, finish) {
  onDone = finish;
  S = state;
  S.visits ||= {}; S.changes ||= {}; S.first ||= {};
  if (!S.started) return instructions();
  if (Date.now() >= S.endsAt) return finishExam(true);
  render();
  startTicker();
}

// ------------------------------------------------------------- Instructions
function instructions() {
  const qs = S.order.map((id) => bank.get(id));
  const total = qs.reduce((s, q) => s + q.marks, 0);
  const n1 = qs.filter((q) => q.marks === 1).length, n2 = qs.length - n1;
  const app = $("#app");
  document.body.classList.add("exam-mode");
  app.innerHTML = `
  <div class="gx">
    <div class="gx-top"><div class="gx-brand"><span class="gx-logo">GATE</span>${esc(CONFIG.EXAM_TITLE)}</div>
      <div class="gx-cand"><span class="gx-avatar" aria-hidden="true">${esc(S.user_name[0])}</span>${esc(S.user_name)}</div></div>
    <div class="gx-instr">
      <h2>Instructions</h2>
      <h3>${esc(S.title)}</h3>
      <ol>
        <li>The test has <b>${qs.length} questions</b> for a total of <b>${total} marks</b> (${n1} one-mark and ${n2} two-mark questions). You have <b>${S.minutes} minutes</b>.</li>
        <li>The clock is shown at the top right. When it reaches zero the test is submitted automatically. You can also submit earlier.</li>
        <li>The question palette on the right shows the status of each question:
          <div class="gx-legend gx-legend-big">
            <span><i class="pal nv">1</i> You have not visited the question yet.</span>
            <span><i class="pal na">2</i> You have not answered the question.</span>
            <span><i class="pal a">3</i> You have answered the question.</span>
            <span><i class="pal mr">4</i> You have NOT answered but marked it for review.</span>
            <span><i class="pal amr">5</i> You have answered and marked it for review. <b>This answer will be evaluated.</b></span>
          </div></li>
        <li>Click a number in the palette to go to that question directly. <b>An answer is saved only when you click "Save &amp; Next" or "Mark for Review &amp; Next".</b> If you move away without saving, the choice is lost.</li>
        <li><b>MCQ</b> (one correct option): +1 or +2 for a correct answer; a wrong answer loses 1/3 or 2/3 of a mark.</li>
        <li><b>MSQ</b> (one or more correct options): marks only if you choose exactly all the correct options. No negative marks, no partial marks.</li>
        <li><b>NAT</b> (numerical answer): type the number with the on-screen keypad. No negative marks. Where a range is accepted, any value inside it is correct.</li>
        <li>A scientific calculator is available from the <b>Calculator</b> button. Physical calculators are not allowed in GATE, so practise with this one.</li>
      </ol>
      <label class="gx-agree"><input type="checkbox" id="agree"> I have read and understood the instructions. I am ready to begin.</label>
      <div class="gx-instr-foot">
        <button class="btn" id="gx-cancel">Back to portal</button>
        <button class="btn gx-btn-blue" id="gx-begin" disabled>I am ready to begin</button>
      </div>
    </div>
  </div>`;
  $("#agree").onchange = (e) => { $("#gx-begin").disabled = !e.target.checked; };
  $("#gx-cancel").onclick = () => { discardExam(S.user_id); S = null; document.body.classList.remove("exam-mode"); location.hash = "#/home"; };
  $("#gx-begin").onclick = () => {
    S.started = true;
    S.startedAt = new Date().toISOString();
    S.endsAt = Date.now() + S.minutes * 60000;
    visit(0);
    persist();
    render();
    startTicker();
  };
}

// ------------------------------------------------------------- Main screen
function secIndexOf(i) {
  let n = 0;
  for (let s = 0; s < S.sections.length; s++) {
    n += S.sections[s].ids.length;
    if (i < n) return s;
  }
  return S.sections.length - 1;
}
function visit(i) {
  S.cur = i;
  const id = S.order[i];
  if (S.status[id] === "nv") S.status[id] = "na";
  S.visits[id] = (S.visits[id] || 0) + 1;
  S.draft = S.saved[id] ?? "";
}

function render() {
  document.body.classList.add("exam-mode");
  const id = S.order[S.cur];
  const q = bank.get(id);
  const si = secIndexOf(S.cur);
  const sec = S.sections[si];
  const neg = q.type === "MCQ" ? (q.marks === 1 ? "1/3" : "2/3") : "0";
  const app = $("#app");
  app.innerHTML = `
  <div class="gx">
    <div class="gx-top">
      <div class="gx-brand"><span class="gx-logo">GATE</span>${esc(CONFIG.EXAM_TITLE)}</div>
      <div class="gx-tools">
        <button class="gx-tool" id="gx-calc">Calculator</button>
        <button class="gx-tool" id="gx-help">Instructions</button>
      </div>
    </div>
    <div class="gx-body">
      <main class="gx-main">
        <div class="gx-bar">
          <div class="gx-sectabs" role="tablist">${S.sections.map((s, k) =>
            `<button role="tab" class="gx-sectab ${k === si ? "on" : ""}" data-sec="${k}" aria-selected="${k === si}">${esc(s.name)}</button>`).join("")}</div>
          <div class="gx-time">Time Left: <b id="gx-clock">--:--:--</b></div>
        </div>
        <div class="gx-qhead">
          <span>Question Type: <b>${q.type}</b></span>
          <span>Marks for correct answer: <b class="pos">${q.marks}</b> | Negative Marks: <b class="neg">${neg}</b></span>
        </div>
        <div class="gx-qno">Question No. ${S.cur + 1}</div>
        <div class="gx-q" id="gx-q">
          <div class="gx-stem">${richText(q.question)}</div>
          ${answerArea(q)}
        </div>
        <div class="gx-foot">
          <div>
            <button class="btn gx-btn" id="gx-mark">Mark for Review &amp; Next</button>
            <button class="btn gx-btn" id="gx-clear">Clear Response</button>
          </div>
          <div>
            <button class="btn gx-btn" id="gx-prev" ${S.cur === 0 ? "disabled" : ""}>&lt;&lt; Back</button>
            <button class="btn gx-btn-blue" id="gx-save">Save &amp; Next</button>
          </div>
        </div>
      </main>
      <aside class="gx-side" aria-label="Question palette">
        <div class="gx-who"><span class="gx-avatar big" aria-hidden="true">${esc(S.user_name[0])}</span><div><b>${esc(S.user_name)}</b><small>${esc(S.title)}</small></div></div>
        ${legend()}
        <div class="gx-palhead">${esc(sec.name)}</div>
        <div class="gx-palette">${sec.ids.map((qid) => {
          const k = S.order.indexOf(qid);
          return `<button class="pal ${S.status[qid]} ${k === S.cur ? "cur" : ""}" data-go="${k}" aria-label="Question ${k + 1}, ${ST[S.status[qid]]}">${k + 1}</button>`;
        }).join("")}</div>
        <div class="gx-submit"><button class="btn gx-btn-blue" id="gx-submit">Submit</button></div>
      </aside>
    </div>
  </div>`;
  wire(q);
  tick(true);
}

function legend() {
  const c = { nv: 0, na: 0, a: 0, mr: 0, amr: 0 };
  for (const id of S.order) c[S.status[id]]++;
  return `<div class="gx-legend">
    <span><i class="pal a">${c.a}</i>Answered</span>
    <span><i class="pal na">${c.na}</i>Not Answered</span>
    <span><i class="pal nv">${c.nv}</i>Not Visited</span>
    <span><i class="pal mr">${c.mr}</i>Marked for Review</span>
    <span class="wide"><i class="pal amr">${c.amr}</i>Answered &amp; Marked for Review (will be considered for evaluation)</span>
  </div>`;
}

function answerArea(q) {
  const d = S.draft;
  if (q.type === "MCQ" || q.type === "MSQ") {
    const chosen = q.type === "MSQ" ? d.split(";").filter(Boolean) : [d];
    const input = q.type === "MCQ" ? "radio" : "checkbox";
    return `<div class="gx-opts" role="${q.type === "MCQ" ? "radiogroup" : "group"}">${q.options.map((o, k) => {
      const L = "ABCD"[k];
      return `<label class="gx-opt"><input type="${input}" name="opt" value="${L}" ${chosen.includes(L) ? "checked" : ""}>
        <span class="gx-optl">(${L})</span><span class="gx-optt">${richText(o)}</span></label>`;
    }).join("")}</div>`;
  }
  return `<div class="gx-nat">
    <input id="gx-natin" class="gx-natin" readonly value="${esc(d)}" aria-label="Numerical answer">
    <div class="gx-keypad">
      <button data-key="bs" class="wide">Backspace</button>
      ${["7", "8", "9", "4", "5", "6", "1", "2", "3", "0", ".", "-"].map((k) => `<button data-key="${k}">${k}</button>`).join("")}
      <button data-key="clr" class="wide">Clear All</button>
    </div></div>`;
}

function wire(q) {
  const app = $("#app");
  if (q.type === "MCQ") {
    $$("input[name=opt]", app).forEach((el) => el.onchange = () => { S.draft = el.value; persist(); });
  } else if (q.type === "MSQ") {
    $$("input[name=opt]", app).forEach((el) => el.onchange = () => {
      S.draft = $$("input[name=opt]:checked", app).map((x) => x.value).sort().join(";");
      persist();
    });
  } else {
    $$(".gx-keypad button", app).forEach((b) => b.onclick = () => {
      const k = b.dataset.key;
      let v = S.draft;
      if (k === "bs") v = v.slice(0, -1);
      else if (k === "clr") v = "";
      else if (k === "-") v = v.startsWith("-") ? v.slice(1) : "-" + v;
      else if (k === "." && v.includes(".")) return;
      else if (v.replace(/[-.]/g, "").length < 12) v += k;
      S.draft = v;
      $("#gx-natin").value = v;
      persist();
    });
  }
  $("#gx-save").onclick = () => { commit(false); next(); };
  $("#gx-mark").onclick = () => { commit(true); next(); };
  $("#gx-clear").onclick = () => {
    const id = S.order[S.cur];
    S.draft = "";
    delete S.saved[id];
    S.status[id] = "na";
    persist();
    render();
  };
  $("#gx-prev").onclick = () => { if (S.cur > 0) { visit(S.cur - 1); persist(); render(); } };
  $$("[data-go]", app).forEach((b) => b.onclick = () => { visit(+b.dataset.go); persist(); render(); });
  $$("[data-sec]", app).forEach((b) => b.onclick = () => {
    visit(S.order.indexOf(S.sections[+b.dataset.sec].ids[0]));
    persist();
    render();
  });
  $("#gx-submit").onclick = confirmSubmit;
  $("#gx-calc").onclick = openCalculator;
  $("#gx-help").onclick = () => modal("Instructions", `<ul class="plain">
    <li>An answer counts only after <b>Save &amp; Next</b> or <b>Mark for Review &amp; Next</b>.</li>
    <li>MCQ: wrong answers lose 1/3 (1-mark) or 2/3 (2-mark). MSQ and NAT: no negative marks.</li>
    <li>MSQ needs exactly all correct options. NAT: use the keypad.</li>
    <li>Purple with a green tick = answered and marked for review: it <b>is</b> evaluated.</li></ul>`);
}

function commit(mark) {
  const id = S.order[S.cur];
  const has = S.draft !== "" && S.draft !== "-" && S.draft !== ".";
  if (has) {
    if (S.first[id] == null) S.first[id] = S.draft;
    if (S.saved[id] != null && S.saved[id] !== S.draft) S.changes[id] = (S.changes[id] || 0) + 1;
    S.saved[id] = S.draft;
    S.status[id] = mark ? "amr" : "a";
  }
  else { delete S.saved[id]; S.status[id] = mark ? "mr" : "na"; }
  persist();
}
function next() {
  if (S.cur < S.order.length - 1) visit(S.cur + 1);
  else visit(S.cur); // stay on the last question
  persist();
  render();
}

// ------------------------------------------------------------- Timer
function startTicker() {
  clearInterval(ticker);
  S.lastTick = Date.now();
  ticker = setInterval(() => tick(false), 1000);
}
function tick(displayOnly) {
  if (!S) return;
  if (!displayOnly) {
    const now = Date.now();
    // wall-clock time since the last tick (browsers slow timers in background tabs);
    // gaps over 30 min (e.g. a sleeping laptop) are not charged to the question
    const dt = Math.min(1800, Math.max(0, Math.round((now - (S.lastTick || now)) / 1000)));
    S.lastTick = now;
    S.time[S.order[S.cur]] += dt;
    persist();
  }
  const left = Math.max(0, Math.round((S.endsAt - Date.now()) / 1000));
  const el = $("#gx-clock");
  if (el) {
    const h = String(Math.floor(left / 3600)).padStart(2, "0"), m = String(Math.floor(left % 3600 / 60)).padStart(2, "0"), s = String(left % 60).padStart(2, "0");
    el.textContent = `${h}:${m}:${s}`;
    el.parentElement.classList.toggle("low", left < 300);
  }
  if (left <= 0 && !displayOnly) finishExam(true);
}

// ------------------------------------------------------------- Submit
async function confirmSubmit() {
  const rows = S.sections.map((sec) => {
    const c = { nv: 0, na: 0, a: 0, mr: 0, amr: 0 };
    for (const id of sec.ids) c[S.status[id]]++;
    return `<tr><td>${esc(sec.name)}</td><td>${sec.ids.length}</td><td>${c.a}</td><td>${c.na}</td><td>${c.mr}</td><td>${c.amr}</td><td>${c.nv}</td></tr>`;
  }).join("");
  const ok = await modal("Exam Summary", `
    <table class="tbl gx-sum"><thead><tr><th>Section</th><th>No. of Questions</th><th>Answered</th><th>Not Answered</th>
    <th>Marked for Review</th><th>Answered &amp; Marked for Review (will be evaluated)</th><th>Not Visited</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="center"><b>Are you sure you want to submit the exam?</b></p>`,
    [{ label: "No", value: false }, { label: "Yes", cls: "gx-btn-blue", value: true }]);
  if (ok) finishExam(false);
}

function finishExam(timeUp) {
  clearInterval(ticker);
  closeCalculator();
  document.body.classList.remove("exam-mode");
  const st = S;
  S = null;
  const answers = {};
  for (const id of st.order) answers[id] = (st.status[id] === "a" || st.status[id] === "amr") ? st.saved[id] : "";
  const marked = Object.fromEntries(st.order.map((id) => [id, st.status[id] === "mr" || st.status[id] === "amr"]));
  const unvisited = st.order.filter((id) => st.status[id] === "nv");
  onDone({ ...st, answers, marked, unvisited, timeUp, finishedAt: new Date().toISOString() });
  discardExam(st.user_id);
}
