// Student pages: dashboard, building a test, adaptive practice, history, real PYQs.
import { db } from "./db.js";
import { bank, SECTIONS, isCorrect, marksFor, answerText } from "./bank.js";
import { level } from "./ability.js";
import { buildTopicTest, buildMock, buildMistakes, minutesFor, nextAdaptive, newPracticeSession } from "./generator.js";
import { createExam, resumeExam, savedExam, discardExam } from "./exam.js";
import {
  state, go, shell, loading, loadStudentData, invalidate, dashboardHTML, drawDashboard, attemptsTable,
  buildRows, reviewCard, wireFlags, lvChip,
} from "./shared.js";
import { $, $$, esc, richText, toast, modal, pct, fmtDuration, uuid, fmtMarks } from "./ui.js";

// ---------------------------------------------------------------- Dashboard
export async function homeView() {
  shell("#/home", loading());
  const d = await loadStudentData(state.user.id);
  const ex = savedExam(state.user.id);
  const pr = savedPractice();
  let assigned = [];
  try { assigned = (await db.assigned()).filter((t) => t.active && !d.attempts.some((a) => a.assigned_test_id === t.id)); } catch (e) { /* offline */ }
  const pending = db.pendingCount();
  shell("#/home", `
    <div class="pagehead"><div><h1>Hi ${esc(state.user.name)}</h1><p class="muted">Your progress across the seven DA sections and General Aptitude.</p></div>
      <div class="actions"><a class="btn btn-primary" href="#/new">Take a test</a><a class="btn" href="#/practice">Adaptive practice</a></div></div>
    ${pending ? `<div class="card warn">${pending} finished test(s) are waiting to upload. They will upload automatically when the connection is back.</div>` : ""}
    ${ex ? `<div class="card banner"><div><b>Test in progress:</b> ${esc(ex.title)}${ex.started ? ` · ${fmtDuration((ex.endsAt - Date.now()) / 1000)} left` : ""}</div>
      <div><button class="btn btn-primary" id="resume">Resume</button> <button class="btn" id="drop">Discard</button></div></div>` : ""}
    ${pr ? `<div class="card banner"><div><b>Practice session in progress:</b> ${pr.items.length} answered</div>
      <div><a class="btn btn-primary" href="#/practice">Continue</a></div></div>` : ""}
    ${assigned.map((t) => `<div class="card banner assigned"><div><b>Test from your teacher:</b> ${esc(t.title)} · ${t.question_ids.length} questions · ${t.duration_min} min</div>
      <div><button class="btn btn-primary" data-assigned="${t.id}">Start</button></div></div>`).join("")}
    ${dashboardHTML(d, { self: true })}`);
  drawDashboard(d);
  $("#resume")?.addEventListener("click", () => go("#/exam"));
  $("#drop")?.addEventListener("click", async () => {
    if (await modal("Discard this test?", "Your answers in it will not be saved.", [{ label: "Keep it", value: false }, { label: "Discard", cls: "btn-danger", value: true }])) {
      discardExam(state.user.id);
      homeView();
    }
  });
  $$("[data-assigned]").forEach((b) => b.onclick = () => {
    const t = assigned.find((x) => x.id === b.dataset.assigned);
    const sections = t.config?.sections || [{ name: "Data Science and Artificial Intelligence", ids: t.question_ids }];
    launch({ title: t.title, mode: "assigned", sections, minutes: t.duration_min, config: t.config, assigned_test_id: t.id });
  });
}

// ---------------------------------------------------------------- Start / finish an exam
async function launch(spec) {
  const old = savedExam(state.user.id);
  if (old) {
    const ok = await modal("You already have a test in progress", `Starting a new one discards <b>${esc(old.title)}</b>.`,
      [{ label: "Cancel", value: false }, { label: "Discard and start", cls: "btn-danger", value: true }]);
    if (!ok) return;
  }
  createExam({ id: uuid(), user: state.user, ...spec });
  go("#/exam");
}

export function examView() {
  const st = savedExam(state.user.id);
  if (!st) { go("#/home"); return; }
  resumeExam(st, finished);
}

async function finished(st) {
  const { attempt, responses } = buildRows(st, state.user);
  $("#app").innerHTML = loading(st.timeUp ? "Time is up. Submitting…" : "Submitting…");
  const r = await db.saveAttempt(attempt, responses);
  if (!r.saved) toast("Saved on this device; will upload when online. (" + r.error + ")", "warn", 6000);
  invalidate(state.user.id);
  if (r.saved) go(`#/result/${attempt.id}`);
  else go("#/home");
}

// ---------------------------------------------------------------- New test
export async function newView(tab = "mock") {
  shell("#/new", loading());
  const d = await loadStudentData(state.user.id);
  const wrongCount = buildMistakes(d.responses, 999).length;
  const gaReady = bank.inSection("GA").length >= 10;
  shell("#/new", `
    <div class="pagehead"><div><h1>Take a test</h1><p class="muted">Every test opens in the GATE exam interface. Questions you have not seen yet are picked first.</p></div></div>
    <div class="tabs" role="tablist">
      ${[["mock", "Full GATE mock"], ["topic", "Topic test"], ["mistakes", "My mistakes"]].map(([k, l]) =>
        `<a role="tab" href="#/new/${k}" class="${tab === k ? "on" : ""}" aria-selected="${tab === k}">${l}</a>`).join("")}
    </div>
    <div class="card" id="pane">${tab === "mock" ? `
      <h3>Full GATE DA mock</h3>
      <ul class="plain">
        <li><b>${gaReady ? 65 : 55} questions, ${gaReady ? 100 : 85} marks, ${gaReady ? 180 : 150} minutes</b>, in the real DA paper's pattern: 25 one-mark and 30 two-mark core questions${gaReady ? " plus 10 General Aptitude questions" : ""}.</li>
        <li>Marks per section follow the 2024 and 2026 papers: Prob &amp; Stats 20, Prog/DS/Algo 17, ML 14, DBMS 11, Linear Algebra 9, AI 8, Calculus 6.</li>
        <li>About half MCQ, a fifth MSQ, the rest NAT. GATE negative marking applies to MCQs only.</li>
        ${gaReady ? "" : `<li class="muted">General Aptitude is not in the question bank yet, so the mock covers the 85 core marks with time scaled to 150 minutes. When the teacher adds GA questions, mocks include them automatically.</li>`}
      </ul>
      <button class="btn btn-primary" id="go-mock">Start the mock</button>` : tab === "topic" ? topicForm(d) : `
      <h3>Retest my mistakes</h3>
      <p>Questions whose most recent answer was wrong: <b>${wrongCount}</b>.</p>
      ${wrongCount ? `<label class="fld inline">How many <select id="mcount">${[5, 10, 15, 20, 30].filter((n) => n <= Math.max(5, wrongCount)).map((n) => `<option ${n === Math.min(10, wrongCount) ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <button class="btn btn-primary" id="go-mist">Start</button>` : `<p class="muted">Nothing to retest yet.</p>`}`}
    </div>`);
  if (tab === "mock") $("#go-mock").onclick = () => {
    const m = buildMock(d.model, d.seen);
    launch({ title: `GATE DA mock ${d.attempts.filter((a) => a.mode === "mock").length + 1}`, mode: "mock", sections: m.sections, minutes: m.minutes, config: { includeGA: m.includeGA } });
  };
  if (tab === "topic") wireTopicForm(d);
  if (tab === "mistakes" && wrongCount) $("#go-mist").onclick = () => {
    const ids = buildMistakes(d.responses, +$("#mcount").value);
    launch({ title: "Mistakes retest", mode: "mistakes", sections: [{ name: "Mistakes", ids }], minutes: minutesFor(ids), config: {} });
  };
}

export function subtopicPicker(d, preselect = []) {
  return SECTIONS.filter((s) => bank.subtopics.some((t) => t.code.startsWith(s.code))).map((s) => {
    const subs = bank.subtopics.filter((t) => t.code.startsWith(s.code));
    return `<fieldset class="pick"><legend><label><input type="checkbox" class="secall" data-sec="${s.code}" ${subs.every((t) => preselect.includes(t.code)) ? "checked" : ""}> ${esc(s.name)}</label></legend>
      <div class="pick-subs">${subs.map((t) => {
        const lv = d ? level(d.model.thetaFor(t.code), d.model.sub[t.code]?.n || 0) : null;
        return `<label><input type="checkbox" name="sub" value="${t.code}" data-sec="${s.code}" ${preselect.includes(t.code) ? "checked" : ""}> ${esc(t.name)} <span class="muted small">(${t.count})</span>${lv ? " " + lvChip(lv) : ""}</label>`;
      }).join("")}</div></fieldset>`;
  }).join("");
}
export function wirePicker(root = document) {
  $$(".secall", root).forEach((c) => c.onchange = () => $$(`input[name=sub][data-sec=${c.dataset.sec}]`, root).forEach((x) => { x.checked = c.checked; }));
}
export const pickedSubs = (root = document) => $$("input[name=sub]:checked", root).map((x) => x.value);

function topicForm(d) {
  return `<h3>Topic test</h3>
    <p class="muted">Choose one or more subtopics. With <b>Auto</b> difficulty, harder questions come up where your ability is higher.</p>
    <div class="row">
      <label class="fld inline">Questions <select id="tcount">${[10, 15, 20, 30, 40, 65].map((n) => `<option ${n === 15 ? "selected" : ""}>${n}</option>`).join("")}</select></label>
      <label class="fld inline">Difficulty <select id="tdiff"><option value="auto">Auto (matches my level)</option><option value="mixed">Mixed</option><option value="medium">1-mark only</option><option value="hard">2-mark only</option></select></label>
      <span class="fld inline">Types ${["MCQ", "MSQ", "NAT"].map((t) => `<label><input type="checkbox" name="ttype" value="${t}" checked> ${t}</label>`).join(" ")}</span>
    </div>
    <div class="picker">${subtopicPicker(d)}</div>
    <button class="btn btn-primary" id="go-topic">Start the topic test</button>`;
}
function wireTopicForm(d) {
  wirePicker();
  $("#go-topic").onclick = () => {
    const subs = pickedSubs();
    if (!subs.length) { toast("Pick at least one subtopic.", "warn"); return; }
    const types = $$("input[name=ttype]:checked").map((x) => x.value);
    if (!types.length) { toast("Pick at least one question type.", "warn"); return; }
    const count = +$("#tcount").value;
    const ids = buildTopicTest({ subtopics: subs, count, difficulty: $("#tdiff").value, types }, d.model, d.seen);
    if (!ids.length) { toast("No questions match these choices.", "warn"); return; }
    if (ids.length < count) toast(`Only ${ids.length} questions match; the test has ${ids.length}.`, "warn");
    const names = subs.map((c) => bank.subtopics.find((s) => s.code === c)?.name);
    const title = names.length === 1 ? names[0] : `Topic test: ${names.length} subtopics`;
    launch({ title, mode: "topic", sections: [{ name: names.length === 1 ? names[0] : "Topic test", ids }], minutes: minutesFor(ids), config: { subtopics: subs, difficulty: $("#tdiff").value, types } });
  };
}

// ---------------------------------------------------------------- Adaptive practice
const PKEY = () => `gda_practice_${state.user.id}`;
function savedPractice() { try { return JSON.parse(localStorage.getItem(PKEY())); } catch (e) { return null; } }
function savePractice(p) { localStorage.setItem(PKEY(), JSON.stringify(p)); }

export async function practiceView(params) {
  shell("#/practice", loading());
  const p = savedPractice();
  const d = await loadStudentData(state.user.id, !!p);
  if (p) {
    // answers from this unfinished session are not in the database yet: apply them
    for (const it of p.items) if (it.response !== "" && bank.get(it.id)) d.model.update(bank.get(it.id), it.correct, it.at);
    invalidate(state.user.id);
    return practiceSession(d, p);
  }
  const pre = params.get("sub") ? [params.get("sub")] : [];
  shell("#/practice", `
    <div class="pagehead"><div><h1>Adaptive practice</h1><p class="muted">One question at a time with the solution straight after. The next question is picked from your weaker areas, at a level you have about a 60% chance of getting right, so it gets harder as you improve.</p></div></div>
    <div class="card">
      <div class="row">
        <label class="fld inline">Focus <select id="pfocus"><option value="auto" ${pre.length ? "" : "selected"}>Auto: my weak areas, across everything</option><option value="pick" ${pre.length ? "selected" : ""}>Only the subtopics I choose</option></select></label>
        <label class="fld inline">Session length <select id="plen"><option value="10">10 questions</option><option value="20" selected>20 questions</option><option value="30">30 questions</option><option value="0">Until I stop</option></select></label>
      </div>
      <div class="picker" id="ppick" ${pre.length ? "" : "hidden"}>${subtopicPicker(d, pre)}</div>
      <button class="btn btn-primary" id="pstart">Start practising</button>
    </div>`);
  wirePicker();
  $("#pfocus").onchange = (e) => { $("#ppick").hidden = e.target.value !== "pick"; };
  $("#pstart").onclick = () => {
    const subs = $("#pfocus").value === "pick" ? pickedSubs() : [];
    if ($("#pfocus").value === "pick" && !subs.length) { toast("Pick at least one subtopic.", "warn"); return; }
    const np = { id: uuid(), startedAt: new Date().toISOString(), subs, goal: +$("#plen").value, items: [], current: null, sessionUsed: [] };
    savePractice(np);
    practiceSession(d, np);
  };
}

function practiceSession(d, p) {
  // rebuild the picker's session memory from what is already answered
  const sess = newPracticeSession();
  for (const id of p.sessionUsed) sess.used.add(id);
  if (!p.current) {
    const q = nextAdaptive(d.model, d.seen, sess, p.subs);
    if (!q) { toast("No more questions in this selection.", "warn"); return endPractice(d, p); }
    p.current = { id: q.id, shownAt: Date.now(), draft: "" };
    p.sessionUsed.push(q.id);
    savePractice(p);
  }
  const q = bank.get(p.current.id);
  const done = p.items.length, right = p.items.filter((i) => i.correct).length;
  const thetaNow = d.model.thetaFor(q.subtopic_code);
  shell("#/practice", `
    <div class="pagehead"><div><h1>Adaptive practice</h1>
      <p class="muted" id="pcount">${done} answered · ${right} right${p.goal ? ` · goal ${p.goal}` : ""}</p></div>
      <button class="btn" id="pend">End session</button></div>
    ${p.goal ? `<div class="progress"><i style="width:${Math.min(100, done / p.goal * 100)}%"></i></div>` : ""}
    <article class="card pq">
      <header><span class="muted">${esc(q.section)} › ${esc(q.subtopic)}</span>
        <span class="pill">${q.type} · ${q.marks} mark${q.marks > 1 ? "s" : ""}</span>
        <span>Your level here: ${lvChip(level(thetaNow, d.model.sub[q.subtopic_code]?.n || 0))}</span></header>
      <div class="stem">${richText(q.question)}</div>
      <form id="pform">${practiceInputs(q)}
        <div class="row"><button class="btn btn-primary" id="pcheck">Check answer</button>
        <button type="button" class="btn" id="pskip">Skip</button></div></form>
      <div id="pfb"></div>
    </article>`);
  $("#pend").onclick = () => endPractice(d, p);
  $("#pskip").onclick = () => record(d, p, q, "");
  $("#pform").onsubmit = (e) => {
    e.preventDefault();
    const val = q.type === "NAT" ? $("#pnat").value.trim()
      : $$("input[name=popt]:checked").map((x) => x.value).sort().join(";");
    if (!val) { toast("Choose or type an answer, or press Skip.", "warn"); return; }
    if (q.type === "NAT" && !Number.isFinite(parseFloat(val))) { toast("Type a number.", "warn"); return; }
    record(d, p, q, val);
  };
}
function practiceInputs(q) {
  if (q.type === "NAT") return `<label class="fld">Your answer <input id="pnat" inputmode="decimal" autocomplete="off" placeholder="number"></label>`;
  const t = q.type === "MCQ" ? "radio" : "checkbox";
  return `<div class="popts">${q.options.map((o, k) => `<label class="popt"><input type="${t}" name="popt" value="${"ABCD"[k]}"><b>(${"ABCD"[k]})</b> <span>${richText(o)}</span></label>`).join("")}</div>
    ${q.type === "MSQ" ? '<p class="muted small">One or more options may be correct.</p>' : ""}`;
}
function record(d, p, q, val) {
  const before = d.model.thetaFor(q.subtopic_code);
  const correct = val !== "" && isCorrect(q, val);
  const time = Math.round((Date.now() - p.current.shownAt) / 1000);
  if (val !== "") {
    d.model.update(q, correct, new Date().toISOString());
  }
  const after = d.model.thetaFor(q.subtopic_code);
  p.items.push({ id: q.id, response: val, correct, time, at: new Date().toISOString() });
  p.current = null;
  savePractice(p);
  const nRight = p.items.filter((i) => i.correct).length;
  $("#pcount").textContent = `${p.items.length} answered · ${nRight} right${p.goal ? ` · goal ${p.goal}` : ""}`;
  $$("#pform input, #pform button").forEach((x) => { x.disabled = true; });
  const delta = after - before;
  $("#pfb").innerHTML = `
    <div class="fb ${val === "" ? "fb-skip" : correct ? "fb-ok" : "fb-bad"}">
      <b>${val === "" ? "Skipped" : correct ? "Correct" : "Not quite"}</b> · Answer: <b>${esc(answerText(q))}</b>
      ${val !== "" ? `<span class="muted"> · ability here ${delta >= 0 ? "▲" : "▼"} ${Math.abs(delta).toFixed(2)}</span>` : ""}
    </div>
    <div class="sol"><b>Solution.</b> ${richText(q.solution)}</div>
    <div class="row"><button class="btn btn-primary" id="pnext">${p.goal && p.items.length >= p.goal ? "Finish session" : "Next question"}</button>
      <button class="link flag" data-q="${q.id}">Report a problem</button></div>`;
  // mark the options
  $$("input[name=popt]").forEach((x) => {
    const ok = q.answer.split(";").includes(x.value);
    const cls = ok ? "ok" : x.checked ? "bad" : null;
    if (cls) x.closest("label").classList.add(cls);
  });
  wireFlags($("#pfb"));
  $("#pnext").focus();
  $("#pnext").onclick = () => (p.goal && p.items.length >= p.goal ? endPractice(d, p) : practiceSession(d, p));
}
async function endPractice(d, p) {
  localStorage.removeItem(PKEY());
  if (!p.items.length) { go("#/home"); return; }
  const finishedAt = new Date().toISOString();
  const st = {
    id: p.id, mode: "practice", title: `Adaptive practice (${p.items.length} questions)`, config: { subtopics: p.subs },
    order: p.items.map((i) => i.id), answers: Object.fromEntries(p.items.map((i) => [i.id, i.response])),
    time: Object.fromEntries(p.items.map((i) => [i.id, i.time])), startedAt: p.startedAt, finishedAt, minutes: null,
  };
  const { attempt, responses } = buildRows(st, state.user);
  responses.forEach((r, k) => { r.answered_at = p.items[k].at; });
  attempt.duration_sec = p.items.reduce((s, i) => s + i.time, 0);
  shell("#/practice", loading("Saving your session…"));
  const r = await db.saveAttempt(attempt, responses);
  if (!r.saved) toast("Saved on this device; will upload when online.", "warn", 6000);
  invalidate(state.user.id);
  go(r.saved ? `#/result/${attempt.id}` : "#/home");
}

// ---------------------------------------------------------------- History
export async function historyView() {
  shell("#/history", loading());
  const d = await loadStudentData(state.user.id);
  shell("#/history", `<div class="pagehead"><div><h1>History</h1><p class="muted">Every test and practice session, newest first.</p></div></div>
    <div class="card">${attemptsTable([...d.attempts].reverse())}</div>`);
}

// ---------------------------------------------------------------- Real PYQs
export async function pyqView() {
  shell("#/pyq", loading());
  const d = state.user.role === "student" ? await loadStudentData(state.user.id) : null;
  const bySub = new Map();
  for (const p of bank.pyq) {
    if (!bySub.has(p.subtopic_code)) bySub.set(p.subtopic_code, []);
    bySub.get(p.subtopic_code).push(p);
  }
  shell("#/pyq", `<div class="pagehead"><div><h1>Real GATE DA questions</h1>
    <p class="muted">Every question from the 2024 and 2026 DA papers, sorted by subtopic, with links to the official question paper and answer key. Use these as the true benchmark.</p></div></div>
    ${SECTIONS.filter((s) => bank.pyq.some((p) => p.subtopic_code.startsWith(s.code))).map((s) => `
      <section class="card"><h3>${esc(s.name)}</h3>
      <table class="tbl"><thead><tr><th>Subtopic</th><th>Year · Q</th><th>Type</th><th class="num">Marks</th><th>What it tests</th><th>Links</th>${d ? "<th></th>" : ""}</tr></thead><tbody>
      ${bank.subtopics.filter((t) => t.code.startsWith(s.code) && bySub.has(t.code)).flatMap((t) => bySub.get(t.code).map((p, i) => `
        <tr>${i === 0 ? `<td rowspan="${bySub.get(t.code).length}">${esc(t.name)}</td>` : ""}<td>${p.year} · Q${p.qno}</td><td>${p.type}</td><td class="num">${p.marks}</td><td>${esc(p.tests)}</td>
        <td><a href="${esc(p.paper)}" target="_blank" rel="noopener">Paper</a> · <a href="${esc(p.key)}" target="_blank" rel="noopener">Key</a></td>
        ${d && i === 0 ? `<td rowspan="${bySub.get(t.code).length}"><a class="btn btn-sm" href="#/practice?sub=${t.code}">Practise</a></td>` : ""}</tr>`)).join("")}
      </tbody></table></section>`).join("")}`);
}
export { fmtMarks, pct };
