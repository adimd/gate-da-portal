// Teacher pages: both students side by side, question management, setting tests.
import { db } from "./db.js";
import { bank, SECTIONS, normMSQ, answerText } from "./bank.js";
import { AbilityModel, level } from "./ability.js";
import { buildTopicTest, buildMock, seenMap, minutesFor } from "./generator.js";
import { lineChart } from "./charts.js";
import { overallFeedback, overallMetrics, notesHTML, PAR_PER_MARK } from "./insights.js";
import {
  state, go, shell, loading, loadStudentData, kpis, sectionStats, dashboardHTML, drawDashboard,
  attemptsTable, lvChip, reviewCard, MODE_LABEL,
} from "./shared.js";
import { subtopicPicker, wirePicker, pickedSubs } from "./student.js";
import { $, $$, esc, richText, toast, modal, pct, fmtDateTime, uuid } from "./ui.js";

const students = () => state.profiles.filter((p) => p.role === "student");
const nameOf = (uid) => state.profiles.find((p) => p.id === uid)?.name || "?";

// ---------------------------------------------------------------- Overview
export async function teacherHome() {
  shell("#/teacher", loading());
  const studs = students();
  const data = await Promise.all(studs.map((s) => loadStudentData(s.id, true)));
  let flags = [], assigned = [];
  try { [flags, assigned] = await Promise.all([db.flags(), db.assigned()]); } catch (e) { /* ignore */ }
  const openFlags = flags.filter((f) => !f.resolved);
  const K = data.map(kpis);
  const S = data.map(sectionStats);
  const M = data.map(overallMetrics);
  const paceOf = (m) => { const t = m.perTest.filter((p) => p.a.mode !== "practice" && p.perMark).slice(-3); return t.length ? t.reduce((s, p) => s + p.perMark, 0) / t.length : null; };
  const negOf = (m) => m.perTest.filter((p) => p.a.mode !== "practice").slice(-3).reduce((s, p) => s + p.neg, 0);
  const allAttempts = data.flatMap((d) => d.attempts).sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at))).slice(0, 12);
  shell("#/teacher", `
    <div class="pagehead"><div><h1>Overview</h1><p class="muted">Both students side by side. Click a name for the full breakdown.</p></div>
      <div class="actions"><button class="btn" id="export">Export all answers (CSV)</button></div></div>
    ${openFlags.length ? `<div class="card warn"><b>${openFlags.length}</b> question report(s) from students. <a href="#/teacher/questions?tab=flags">Review them</a></div>` : ""}
    <section class="kpis kpis-${studs.length}">
      ${studs.map((s, i) => `<a class="kpi kpi-link" href="#/teacher/student/${s.id}">
        <span>${esc(s.name)}</span><b>${K[i].projected == null ? "–" : K[i].projected.toFixed(1)}<i>/85</i></b>
        <small>${lvChip(K[i].level)} · ${K[i].answered} answered · accuracy ${pct(K[i].accuracy)} · ${K[i].tests} tests</small></a>`).join("")}
    </section>
    <section class="card"><h3>Habits compared</h3>
      <table class="tbl"><thead><tr><th>Measure</th>${studs.map((s) => `<th class="num">${esc(s.name)}</th>`).join("")}</tr></thead><tbody>
        <tr><td>Seconds per mark, last 3 timed tests (GATE pace ≈ ${PAR_PER_MARK})</td>${M.map((m) => `<td class="num">${paceOf(m) == null ? "–" : Math.round(paceOf(m))}</td>`).join("")}</tr>
        <tr><td>Average time per answered question</td>${M.map((m) => `<td class="num">${m.avgTime == null ? "–" : Math.round(m.avgTime) + " s"}</td>`).join("")}</tr>
        <tr><td>Marks lost to wrong MCQs, last 3 timed tests</td>${M.map((m) => `<td class="num">${(Math.round(negOf(m) * 100) / 100)}</td>`).join("")}</tr>
        <tr><td>Accuracy on quick answers (under 0.4× usual time)</td>${M.map((m) => `<td class="num">${pct(m.fast.acc)} <span class="muted small">(${m.fast.n})</span></td>`).join("")}</tr>
        <tr><td>Accuracy on long questions (over 1.5×)</td>${M.map((m) => `<td class="num">${pct(m.slow.acc)} <span class="muted small">(${m.slow.n})</span></td>`).join("")}</tr>
        ${["MCQ", "MSQ", "NAT"].map((t, k) => `<tr><td>${t} accuracy</td>${M.map((m) => `<td class="num">${pct(m.byType[k].acc)} <span class="muted small">(${m.byType[k].n})</span></td>`).join("")}</tr>`).join("")}
      </tbody></table></section>
    <section class="grid2">${studs.map((s, i) => `<div class="card"><h3>Feedback: ${esc(s.name)}</h3>${notesHTML(overallFeedback(data[i]).slice(0, 5), false)}</div>`).join("")}</section>
    <section class="card"><h3>Projected GATE score after each test</h3>
      ${data.some((d) => d.history.length >= 2) ? '<div class="chart tall"><canvas id="ch-both" aria-label="Projected GATE score after each test, both students"></canvas></div>' : '<p class="muted">Appears once a student has taken two tests.</p>'}
      <p class="muted small">x-axis: each student's own test number (1st, 2nd, …).</p></section>
    <section class="card"><h3>Sections compared</h3>
      <table class="tbl"><thead><tr><th>Section</th>${studs.map((s) => `<th>${esc(s.name)}</th><th class="num">Accuracy</th>`).join("")}</tr></thead><tbody>
      ${S[0] ? S[0].map((sec, k) => `<tr><td>${esc(sec.name)}</td>${S.map((ss) => `<td>${lvChip(ss[k].lv)}</td><td class="num">${pct(ss[k].n ? ss[k].c / ss[k].n : null)} <span class="muted small">(${ss[k].n})</span></td>`).join("")}</tr>`).join("") : ""}
      </tbody></table></section>
    <section class="card"><h3>Recent tests</h3>${attemptsTable(allAttempts, nameOf)}</section>
    <section class="card"><h3>Tests you have set</h3>
      ${assigned.length ? `<table class="tbl"><thead><tr><th>Title</th><th class="num">Questions</th><th class="num">Minutes</th>${studs.map((s) => `<th>${esc(s.name)}</th>`).join("")}<th>Status</th><th></th></tr></thead><tbody>
      ${assigned.map((t) => `<tr><td>${esc(t.title)}</td><td class="num">${t.question_ids.length}</td><td class="num">${t.duration_min}</td>
        ${data.map((d) => { const a = d.attempts.find((x) => x.assigned_test_id === t.id); return `<td>${a ? `<a href="#/result/${a.id}">${a.score} / ${a.max_score}</a>` : '<span class="muted">not taken</span>'}</td>`; }).join("")}
        <td>${t.active ? "Open" : "Closed"}</td><td><button class="btn btn-sm" data-toggle="${t.id}">${t.active ? "Close" : "Reopen"}</button></td></tr>`).join("")}
      </tbody></table>` : '<p class="muted">None yet. Use <a href="#/teacher/assign">Set a test</a> to give both students the same questions.</p>'}</section>`);
  const withHist = data.map((d, i) => ({ d, s: studs[i] })).filter((x) => x.d.history.length);
  if ($("#ch-both")) {
    const n = Math.max(...withHist.map((x) => x.d.history.length));
    lineChart($("#ch-both"), {
      labels: Array.from({ length: n }, (_, i) => String(i + 1)),
      datasets: withHist.map((x) => ({ label: x.s.name, data: x.d.history.map((h) => +h.projected.toFixed(1)) })),
      yMin: 0, yMax: 85, yTitle: "marks out of 85", legend: true,
    });
  }
  $$("[data-toggle]").forEach((b) => b.onclick = async () => {
    const t = assigned.find((x) => x.id === b.dataset.toggle);
    await db.upsertAssigned({ ...t, active: !t.active });
    teacherHome();
  });
  $("#export").onclick = () => exportCSV(data);
}

function exportCSV(data) {
  const titles = new Map(data.flatMap((d) => d.attempts.map((a) => [a.id, a])));
  const head = ["student", "test", "mode", "finished_at", "question_id", "section", "subtopic_code", "concept", "type", "marks", "response", "correct_answer", "attempted", "is_correct", "marks_awarded", "time_sec"];
  const rows = data.flatMap((d) => d.responses.map((r) => {
    const a = titles.get(r.attempt_id) || {};
    const q = bank.get(r.question_id);
    return [nameOf(r.user_id), a.title, a.mode, a.finished_at, r.question_id, r.section, r.subtopic_code, r.concept, r.qtype, r.marks, r.response, q ? q.answer : "", r.attempted, r.is_correct, r.marks_awarded, r.time_sec];
  }));
  const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
  a.download = `gate-da-answers-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

export async function teacherStudent(uid) {
  shell("#/teacher", loading());
  const d = await loadStudentData(uid, true);
  shell("#/teacher", `<div class="pagehead"><div><h1>${esc(nameOf(uid))}</h1><p class="muted">Full progress breakdown.</p></div><a class="btn" href="#/teacher">Back</a></div>
    ${dashboardHTML(d, { self: false })}
    <section class="card"><h3>All tests</h3>${attemptsTable([...d.attempts].reverse())}</section>`);
  drawDashboard(d);
}

// ---------------------------------------------------------------- Questions
export async function questionsView(params) {
  const tab = params.get("tab") || "add";
  shell("#/teacher/questions", loading());
  await bank.load();
  let flags = [];
  try { flags = await db.flags(); } catch (e) { /* ignore */ }
  const portal = bank.custom;
  const tabs = [["add", "Add a question"], ["import", "Import CSV"], ["find", "Find / turn off"], ["portal", `Added here (${portal.length})`], ["flags", `Reports (${flags.filter((f) => !f.resolved).length})`]];
  shell("#/teacher/questions", `
    <div class="pagehead"><div><h1>Questions</h1>
      <p class="muted">${bank.all.length} active questions: ${bank.all.filter((q) => q.source === "bank").length} from the bank file and ${bank.all.filter((q) => q.source === "portal").length} added here.</p></div></div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<a role="tab" href="#/teacher/questions?tab=${k}" class="${tab === k ? "on" : ""}">${l}</a>`).join("")}</div>
    <div class="card" id="qpane"></div>`);
  const pane = $("#qpane");
  if (tab === "add") addForm(pane);
  if (tab === "import") importPane(pane);
  if (tab === "find") findPane(pane);
  if (tab === "portal") portalPane(pane, portal);
  if (tab === "flags") flagsPane(pane, flags);
}

function sectionOptions(sel) {
  return SECTIONS.map((s) => `<option value="${s.code}" ${s.code === sel ? "selected" : ""}>${esc(s.name)}</option>`).join("");
}
function subOptions(secCode, sel) {
  return bank.subtopics.filter((t) => t.code.startsWith(secCode))
    .map((t) => `<option value="${t.code}" ${t.code === sel ? "selected" : ""}>${esc(t.name)}</option>`).join("") + '<option value="__new">+ New subtopic…</option>';
}

function addForm(pane, q = null) {
  const sec = q ? q.subtopic_code.slice(0, 2) : "PS";
  pane.innerHTML = `<h3>${q ? "Edit question " + esc(q.id) : "Add a question"}</h3>
    <form id="qf" class="qform">
      <div class="row">
        <label class="fld">Section <select name="sec">${sectionOptions(sec)}</select></label>
        <label class="fld grow">Subtopic <select name="sub">${subOptions(sec, q?.subtopic_code)}</select></label>
        <label class="fld grow" id="newsub" hidden>New subtopic name <input name="newsub"></label>
      </div>
      <div class="row">
        <label class="fld">Type <select name="type">${["MCQ", "MSQ", "NAT"].map((t) => `<option ${q?.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="fld">Marks <select name="marks"><option ${q?.marks === 1 ? "selected" : ""}>1</option><option ${q?.marks === 2 ? "selected" : ""}>2</option></select></label>
        <label class="fld grow">Concept (short tag, used to avoid near-repeats) <input name="concept" value="${esc(q?.concept || "")}" required></label>
      </div>
      <label class="fld">Question <textarea name="question" rows="5" required placeholder="Indent lines by 4 spaces to show them as code.">${esc(q?.question || "")}</textarea></label>
      <div id="optbox">${"ABCD".split("").map((L, k) => `<label class="fld">Option ${L} <input name="opt${L}" value="${esc(q?.options?.[k] || "")}"></label>`).join("")}</div>
      <div class="row">
        <label class="fld grow">Answer <input name="answer" value="${esc(q?.answer || "")}" required placeholder="MCQ: B · MSQ: A;C · NAT: 12 or 0.62 to 0.64"></label>
      </div>
      <label class="fld">Solution <textarea name="solution" rows="3">${esc(q?.solution || "")}</textarea></label>
      <div class="row"><button class="btn btn-primary">${q ? "Save changes" : "Add question"}</button><button type="button" class="btn" id="qprev">Preview</button></div>
    </form><div id="qpreview"></div>`;
  const f = $("#qf");
  const syncType = () => { $("#optbox").hidden = f.type.value === "NAT"; };
  syncType();
  f.type.onchange = syncType;
  f.sec.onchange = () => { f.sub.innerHTML = subOptions(f.sec.value); $("#newsub").hidden = true; };
  f.sub.onchange = () => { $("#newsub").hidden = f.sub.value !== "__new"; };
  $("#qprev").onclick = () => {
    try { const nq = formQuestion(f, q); $("#qpreview").innerHTML = reviewCard(nq, null, 1); }
    catch (e) { toast(e.message, "warn"); }
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const nq = formQuestion(f, q);
      await db.upsertCustom({ ...nq, active: true });
      toast(`Saved as ${nq.id}. It can appear in tests right away.`, "ok");
      await bank.load();
      addForm(pane);
    } catch (err) { toast(err.message, "warn", 6000); }
  };
}

function validate(q) {
  if (!q.question.trim()) throw new Error("The question text is empty.");
  if (q.type === "MCQ") {
    if (!/^[ABCD]$/.test(q.answer)) throw new Error("MCQ answer must be one letter A–D.");
  } else if (q.type === "MSQ") {
    q.answer = normMSQ(q.answer);
    if (!/^[ABCD](;[ABCD])*$/.test(q.answer)) throw new Error("MSQ answer must be letters like A;C.");
  } else {
    const a = q.answer;
    const ok = a.includes(" to ") ? a.split(" to ").every((x) => Number.isFinite(parseFloat(x))) : Number.isFinite(parseFloat(a));
    if (!ok) throw new Error("NAT answer must be a number or a range like 0.62 to 0.64.");
  }
  if (q.type !== "NAT" && q.options.some((o) => !o.trim())) throw new Error("Fill all four options.");
  return q;
}
function newSubCode(secCode) {
  const nums = bank.subtopics.filter((t) => t.code.startsWith(secCode)).map((t) => parseInt(t.code.slice(2), 10));
  return secCode + String((nums.length ? Math.max(...nums) : 0) + 1).padStart(2, "0");
}
function formQuestion(f, old) {
  const sec = SECTIONS.find((s) => s.code === f.sec.value);
  let code = f.sub.value, subName;
  if (code === "__new") {
    subName = f.newsub.value.trim();
    if (!subName) throw new Error("Give the new subtopic a name.");
    code = newSubCode(sec.code);
  } else subName = bank.subtopics.find((t) => t.code === code).name;
  const type = f.type.value, marks = +f.marks.value;
  return validate({
    id: old?.id || bank.nextId(code), section: sec.name, subtopic_code: code, subtopic: subName,
    concept: f.concept.value.trim() || "general", type, marks, difficulty: marks === 2 ? "Hard" : "Medium",
    question: f.question.value.replace(/\r\n/g, "\n"), options: type === "NAT" ? [] : "ABCD".split("").map((L) => f["opt" + L].value),
    answer: f.answer.value.trim().toUpperCase().replace(" TO ", " to "), solution: f.solution.value,
  });
}

// CSV with the same columns as the spreadsheet's "Question bank" tab.
function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
function importPane(pane) {
  pane.innerHTML = `<h3>Import questions from a CSV file</h3>
    <p>Use the same columns as the spreadsheet: <code>ID, Section, Subtopic, Type, Marks, Question, Option A, Option B, Option C, Option D, Answer, Solution, Difficulty, Concept</code>.
    ID may be blank (one is made). Section must be one of the seven DA sections or General Aptitude. A new subtopic name creates a new subtopic.</p>
    <p class="muted small">For large permanent changes it is better to edit the spreadsheet and rebuild <code>data/questions.json</code> with <code>tools/xlsx_to_json.py</code> (see README). Imports here are stored in Supabase.</p>
    <input type="file" id="csv" accept=".csv,text/csv"> <div id="csvout"></div>`;
  $("#csv").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const rows = parseCSV(await file.text());
    const head = rows[0].map((h) => h.trim());
    const col = (n) => head.indexOf(n);
    const need = ["Section", "Subtopic", "Type", "Marks", "Question", "Answer"];
    const miss = need.filter((n) => col(n) < 0);
    if (miss.length) { $("#csvout").innerHTML = `<p class="bad">Missing columns: ${miss.join(", ")}</p>`; return; }
    const ok = [], bad = [];
    const newSubs = new Map();
    rows.slice(1).forEach((r, i) => {
      try {
        const get = (n) => (col(n) >= 0 ? (r[col(n)] || "").trim() : "");
        const sec = SECTIONS.find((s) => s.name.toLowerCase() === get("Section").toLowerCase());
        if (!sec) throw new Error(`unknown section "${get("Section")}"`);
        let sub = bank.subtopics.find((t) => t.code.startsWith(sec.code) && t.name.toLowerCase() === get("Subtopic").toLowerCase());
        let code = sub?.code;
        if (!code) {
          const key = sec.code + "|" + get("Subtopic");
          if (!newSubs.has(key)) {
            const taken = [...newSubs.values()].filter((c) => c.startsWith(sec.code)).length;
            const base = parseInt(newSubCode(sec.code).slice(2), 10) + taken;
            newSubs.set(key, sec.code + String(base).padStart(2, "0"));
          }
          code = newSubs.get(key);
        }
        const type = get("Type").toUpperCase(), marks = parseInt(get("Marks"), 10);
        if (!["MCQ", "MSQ", "NAT"].includes(type)) throw new Error("Type must be MCQ, MSQ or NAT");
        if (![1, 2].includes(marks)) throw new Error("Marks must be 1 or 2");
        ok.push(validate({
          id: get("ID") || null, section: sec.name, subtopic_code: code, subtopic: sub?.name || get("Subtopic"),
          concept: get("Concept") || "general", type, marks, difficulty: get("Difficulty") || (marks === 2 ? "Hard" : "Medium"),
          question: get("Question"), options: type === "NAT" ? [] : ["Option A", "Option B", "Option C", "Option D"].map(get),
          answer: get("Answer").toUpperCase().replace(" TO ", " to "), solution: get("Solution"),
        }));
      } catch (err) { bad.push(`Row ${i + 2}: ${err.message}`); }
    });
    // give IDs
    const counters = {};
    for (const q of ok) {
      if (q.id && !bank.get(q.id)) continue;
      if (q.id && bank.get(q.id)?.source === "portal") continue; // update an earlier import
      counters[q.subtopic_code] ||= parseInt(bank.nextId(q.subtopic_code).split("-")[1], 10);
      q.id = `${q.subtopic_code}-${String(counters[q.subtopic_code]++).padStart(3, "0")}`;
    }
    $("#csvout").innerHTML = `<p><b>${ok.length}</b> questions ready${bad.length ? `, <b class="bad">${bad.length}</b> rows with problems` : ""}.</p>
      ${bad.length ? `<ul class="bad small">${bad.slice(0, 20).map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
      ${ok.length ? `<button class="btn btn-primary" id="doimport">Import ${ok.length} questions</button>` : ""}`;
    $("#doimport")?.addEventListener("click", async () => {
      for (const q of ok) await db.upsertCustom({ ...q, active: true });
      toast(`Imported ${ok.length} questions.`, "ok");
      await bank.load();
      go("#/teacher/questions?tab=portal");
    });
  };
}

function findPane(pane) {
  pane.innerHTML = `<h3>Find a question</h3>
    <div class="row"><label class="fld grow">Search by ID or words <input id="qs" placeholder="e.g. PS03-014 or eigenvalue"></label></div>
    <div id="qres"></div>`;
  const run = () => {
    const t = $("#qs").value.trim().toLowerCase();
    if (t.length < 2) { $("#qres").innerHTML = ""; return; }
    const hits = [...bank.byId.values()].filter((q) => q.id.toLowerCase() === t || q.id.toLowerCase().startsWith(t) || q.question.toLowerCase().includes(t)).slice(0, 30);
    $("#qres").innerHTML = hits.map((q) => {
      const off = bank.disabled.has(q.id) || q.inactive;
      return `<div class="qhit ${off ? "off" : ""}">${reviewCard(q, null, q.id)}
        <div class="row"><button class="btn btn-sm" data-off="${q.id}">${off ? "Turn back on" : "Turn off (stop using in tests)"}</button>
        ${q.source === "portal" ? `<button class="btn btn-sm" data-edit="${q.id}">Edit</button>` : ""}</div></div>`;
    }).join("") || '<p class="muted">No match.</p>';
    $$("[data-off]").forEach((b) => b.onclick = async () => {
      const q = bank.get(b.dataset.off);
      if (q.source === "portal") await db.upsertCustom({ ...q, active: !!q.inactive });
      else await db.setStatus(q.id, !bank.disabled.has(q.id), "");
      await bank.load();
      toast("Updated.", "ok");
      run();
    });
    $$("[data-edit]").forEach((b) => b.onclick = () => addForm(pane, bank.get(b.dataset.edit)));
  };
  let t;
  $("#qs").oninput = () => { clearTimeout(t); t = setTimeout(run, 250); };
}

function portalPane(pane, list) {
  pane.innerHTML = `<h3>Questions added in the portal</h3>
    ${list.length ? `<table class="tbl"><thead><tr><th>ID</th><th>Subtopic</th><th>Type</th><th class="num">Marks</th><th>Question</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.map((q) => `<tr><td>${esc(q.id)}</td><td>${esc(q.subtopic)}</td><td>${q.type}</td><td class="num">${q.marks}</td><td>${esc(q.question.slice(0, 90))}${q.question.length > 90 ? "…" : ""}</td>
      <td>${q.active ? "In use" : "Off"}</td><td><button class="btn btn-sm" data-edit="${q.id}">Edit</button> <button class="btn btn-sm" data-act="${q.id}">${q.active ? "Turn off" : "Turn on"}</button></td></tr>`).join("")}
    </tbody></table>` : '<p class="muted">None yet.</p>'}`;
  $$("[data-edit]", pane).forEach((b) => b.onclick = () => addForm(pane, bank.get(b.dataset.edit)));
  $$("[data-act]", pane).forEach((b) => b.onclick = async () => {
    const q = list.find((x) => x.id === b.dataset.act);
    await db.upsertCustom({ ...q, active: !q.active });
    go("#/teacher/questions?tab=portal");
  });
}

function flagsPane(pane, flags) {
  pane.innerHTML = `<h3>Reports from students</h3>
    ${flags.length ? flags.map((f) => {
      const q = bank.get(f.question_id);
      return `<div class="flagrow ${f.resolved ? "off" : ""}"><p><b>${esc(nameOf(f.user_id))}</b> on ${fmtDateTime(f.created_at)}: “${esc(f.note || "no note")}” ${f.resolved ? "<span class='muted'>(resolved)</span>" : ""}</p>
        ${q ? reviewCard(q, null, q.id) : `<p>Question ${esc(f.question_id)} no longer exists.</p>`}
        <div class="row">${f.resolved ? "" : `<button class="btn btn-sm" data-res="${f.id}">Mark resolved</button>`}
        ${q && !bank.disabled.has(q.id) ? `<button class="btn btn-sm" data-off="${q.id}">Turn this question off</button>` : ""}</div></div>`;
    }).join("") : '<p class="muted">No reports.</p>'}`;
  $$("[data-res]", pane).forEach((b) => b.onclick = async () => { await db.resolveFlag(+b.dataset.res || b.dataset.res); go("#/teacher/questions?tab=flags"); });
  $$("[data-off]", pane).forEach((b) => b.onclick = async () => {
    const q = bank.get(b.dataset.off);
    if (q.source === "portal") await db.upsertCustom({ ...q, active: false });
    else await db.setStatus(q.id, true, "reported by a student");
    toast("Turned off.", "ok");
    go("#/teacher/questions?tab=flags");
  });
}

// ---------------------------------------------------------------- Set a test
export async function assignView() {
  shell("#/teacher/assign", loading());
  const data = await Promise.all(students().map((s) => loadStudentData(s.id)));
  const seen = seenMap(data.flatMap((d) => d.responses)); // prefer questions neither has seen
  shell("#/teacher/assign", `
    <div class="pagehead"><div><h1>Set a test</h1><p class="muted">Both students get exactly the same questions, so their scores compare directly. It appears on their dashboards until you close it.</p></div></div>
    <div class="card">
      <div class="row">
        <label class="fld grow">Title <input id="atitle" value="Weekly test ${new Date().toLocaleDateString()}"></label>
        <label class="fld">Kind <select id="akind"><option value="mock">Full GATE mock</option><option value="topic">Topic test</option></select></label>
      </div>
      <div id="atopic" hidden>
        <div class="row">
          <label class="fld inline">Questions <select id="acount">${[10, 15, 20, 30, 40].map((n) => `<option ${n === 20 ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <label class="fld inline">Difficulty <select id="adiff"><option value="mixed">Mixed</option><option value="medium">1-mark only</option><option value="hard">2-mark only</option></select></label>
        </div>
        <div class="picker">${subtopicPicker(null)}</div>
      </div>
      <button class="btn btn-primary" id="agen">Generate</button>
    </div>
    <div id="apreview"></div>`);
  wirePicker();
  $("#akind").onchange = () => { $("#atopic").hidden = $("#akind").value !== "topic"; };
  $("#agen").onclick = () => {
    const neutral = new AbilityModel();
    let sections, minutes;
    if ($("#akind").value === "mock") {
      const m = buildMock(neutral, seen);
      sections = m.sections;
      minutes = m.minutes;
    } else {
      const subs = pickedSubs();
      if (!subs.length) { toast("Pick at least one subtopic.", "warn"); return; }
      const ids = buildTopicTest({ subtopics: subs, count: +$("#acount").value, difficulty: $("#adiff").value, types: [] }, neutral, seen);
      sections = [{ name: "Data Science and Artificial Intelligence", ids }];
      minutes = minutesFor(ids);
    }
    const ids = sections.flatMap((s) => s.ids);
    const marks = ids.reduce((s, id) => s + bank.get(id).marks, 0);
    $("#apreview").innerHTML = `<div class="card"><h3>Preview: ${ids.length} questions, ${marks} marks</h3>
      <div class="row"><label class="fld inline">Minutes <input id="amin" type="number" min="5" value="${minutes}"></label>
        <button class="btn btn-primary" id="apub">Give this test to both students</button><button class="btn" id="aregen">Generate again</button></div>
      <table class="tbl"><thead><tr><th>#</th><th>ID</th><th>Subtopic</th><th>Type</th><th class="num">Marks</th><th>Question</th></tr></thead><tbody>
      ${ids.map((id, i) => { const q = bank.get(id); return `<tr><td>${i + 1}</td><td>${q.id}</td><td>${esc(q.subtopic)}</td><td>${q.type}</td><td class="num">${q.marks}</td><td>${esc(q.question.slice(0, 80))}…</td></tr>`; }).join("")}
      </tbody></table></div>`;
    $("#aregen").onclick = () => $("#agen").click();
    $("#apub").onclick = async () => {
      const t = { id: uuid(), title: $("#atitle").value.trim() || "Test", mode: $("#akind").value, config: { sections }, question_ids: ids, duration_min: +$("#amin").value || minutes, active: true, created_at: new Date().toISOString() };
      await db.upsertAssigned(t);
      toast("Test set. Both students will see it on their dashboard.", "ok");
      go("#/teacher");
    };
  };
}
export { MODE_LABEL, answerText, richText, level };
