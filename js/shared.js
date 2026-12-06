// Pieces used by both the student and teacher pages: app state, page frame,
// loading a student's data, the progress dashboard and the results/review page.
import { db } from "./db.js";
import { bank, SECTIONS, sectionOf, isCorrect, marksFor, answerText } from "./bank.js";
import { replay, level } from "./ability.js";
import { seenMap } from "./generator.js";
import { lineChart, barWithLine } from "./charts.js";
import { testFeedback, overallFeedback, overallMetrics, notesHTML, par, PAR_PER_MARK } from "./insights.js";
import { $, $$, esc, richText, toast, modal, fmtDate, fmtDateTime, pct, fmtMarks, fmtDuration } from "./ui.js";

export const state = { user: null, profiles: [], mine: null, cache: new Map() };

export function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent("hashchange"));
  else location.hash = hash;
}

// ---------------------------------------------------------------- Data
export async function loadStudentData(uid, force = false) {
  if (!force && state.cache.has(uid)) return state.cache.get(uid);
  const [attempts, responses] = await Promise.all([db.attempts(uid), db.responses(uid)]);
  const { model, history } = replay(responses, attempts, (id) => bank.get(id));
  const d = { uid, attempts, responses, model, history, seen: seenMap(responses) };
  state.cache.set(uid, d);
  return d;
}
export const invalidate = (uid) => state.cache.delete(uid);

// ---------------------------------------------------------------- Frame
export function shell(active, content) {
  const u = state.user;
  const nav = u.role === "teacher"
    ? [["#/teacher", "Overview"], ["#/teacher/questions", "Questions"], ["#/teacher/assign", "Set a test"], ["#/pyq", "Real GATE PYQs"]]
    : [["#/home", "Dashboard"], ["#/new", "Take a test"], ["#/practice", "Practice"], ["#/history", "History"], ["#/pyq", "Real GATE PYQs"]];
  $("#app").innerHTML = `
    <header class="top">
      <div class="brand"><span class="logo">DA</span> GATE DA Portal ${db.mode === "demo" ? '<span class="demo" title="Saving to this browser only. Add Supabase keys in js/config.js to save online.">DEMO</span>' : ""}</div>
      <nav>${nav.map(([h, l]) => `<a href="${h}" class="${active === h ? "on" : ""}">${l}</a>`).join("")}</nav>
      <div class="me"><span>${esc(u.name)}</span><button class="link" id="signout">Sign out</button></div>
    </header>
    <main class="page">${content}</main>`;
  $("#signout").onclick = async () => {
    await db.signOut();
    state.user = null;
    state.cache.clear();
    go("#/login");
  };
}
export const loading = (msg = "Loading…") => `<div class="loading">${esc(msg)}</div>`;

// ---------------------------------------------------------------- Stats
export function subtopicStats(d) {
  const m = new Map();
  for (const s of bank.subtopics) m.set(s.code, { ...s, n: 0, c: 0, last: null });
  for (const r of d.responses) {
    if (!r.attempted) continue;
    const s = m.get(r.subtopic_code);
    if (!s) continue;
    s.n++;
    if (r.is_correct) s.c++;
    if (!s.last || r.answered_at > s.last) s.last = r.answered_at;
  }
  for (const s of m.values()) {
    s.theta = d.model.thetaFor(s.code);
    s.lv = level(s.theta, d.model.sub[s.code]?.n || 0);
  }
  return [...m.values()];
}
export function sectionStats(d) {
  return SECTIONS.filter((s) => bank.subtopics.some((t) => t.code.startsWith(s.code))).map((s) => {
    let n = 0, c = 0;
    for (const r of d.responses) if (r.attempted && r.subtopic_code?.startsWith(s.code)) { n++; if (r.is_correct) c++; }
    const st = d.model.sec[s.code];
    return { ...s, n, c, theta: d.model.secTheta(s.code), lv: level(d.model.secTheta(s.code), st?.n || 0) };
  });
}
export function kpis(d) {
  const answered = d.responses.filter((r) => r.attempted);
  const correct = answered.filter((r) => r.is_correct).length;
  const recent = answered.slice(-50);
  const h = d.history;
  const now = h.length ? h[h.length - 1].projected : null;
  const weekAgo = Date.now() - 7 * 864e5;
  const older = [...h].reverse().find((x) => new Date(x.date).getTime() < weekAgo);
  const base = older || h[0];
  return {
    projected: answered.length >= 10 ? now : null,
    change: answered.length >= 10 && base && base !== h[h.length - 1] ? now - base.projected : null,
    changeLabel: older ? "in the last 7 days" : "since the first test",
    level: level(d.model.all.theta, d.model.all.n),
    answered: answered.length,
    accuracy: answered.length ? correct / answered.length : null,
    recentAccuracy: recent.length ? recent.filter((r) => r.is_correct).length / recent.length : null,
    tests: d.attempts.length,
    mocks: d.attempts.filter((a) => a.mode === "mock"),
  };
}
const lvChip = (lv) => `<span class="lv ${lv.cls}">${lv.label}</span>`;
export { lvChip };

// ---------------------------------------------------------------- Dashboard
// opts: {self: bool}  self=false is the teacher looking at a student.
export function dashboardHTML(d, opts = {}) {
  const k = kpis(d);
  const secs = sectionStats(d);
  const subs = subtopicStats(d);
  const weak = Object.values(d.model.concept).filter((c) => c.n >= 3)
    .map((c) => ({ ...c, acc: c.c / c.n })).filter((c) => c.acc < 0.75)
    .sort((a, b) => a.acc - b.acc || b.n - a.n).slice(0, 8);
  const recent = [...d.attempts].reverse().slice(0, 8);
  const empty = !d.responses.length;
  const changeTxt = k.change == null ? "" : `<small class="${k.change >= 0 ? "up" : "down"}">${k.change >= 0 ? "▲" : "▼"} ${Math.abs(k.change).toFixed(1)} ${k.changeLabel}</small>`;
  return `
  ${empty ? `<div class="card hint">${opts.self ? "No answers yet. Take a test or start a practice session, and this page will start tracking your strengths, weak spots and progress." : "This student has not answered any questions yet."}</div>` : ""}
  <section class="kpis">
    <div class="kpi"><span>Projected GATE score</span><b>${k.projected == null ? "–" : k.projected.toFixed(1)}<i>/85</i></b>${changeTxt || "<small>core sections, real-paper pattern</small>"}</div>
    <div class="kpi"><span>Overall level</span><b class="kpi-lv">${lvChip(k.level)}</b><small>ability ${d.model.all.theta.toFixed(2)}</small></div>
    <div class="kpi"><span>Accuracy</span><b>${pct(k.accuracy)}</b><small>last 50 answers: ${pct(k.recentAccuracy)}</small></div>
    <div class="kpi"><span>Questions answered</span><b>${k.answered}</b><small>${k.tests} test${k.tests === 1 ? "" : "s"} and sessions · ${k.mocks.length} full mock${k.mocks.length === 1 ? "" : "s"}</small></div>
  </section>
  ${empty ? "" : `<section class="card"><h3>${opts.self ? "Feedback for you" : "Feedback"}</h3>${notesHTML(overallFeedback(d), opts.self)}</section>`}
  <section class="grid2">
    <div class="card"><h3>Projected GATE score after each test</h3>
      ${d.history.length >= 2 ? '<div class="chart"><canvas id="ch-proj" aria-label="Projected GATE score after each test"></canvas></div>' : '<p class="muted">Appears after two tests.</p>'}</div>
    <div class="card"><h3>Accuracy in each test</h3>
      ${d.history.length >= 2 ? '<div class="chart"><canvas id="ch-acc" aria-label="Accuracy in each test"></canvas></div>' : '<p class="muted">Appears after two tests.</p>'}</div>
  </section>
  ${empty ? "" : timeSectionHTML(d)}
  <section class="card"><h3>Sections</h3>
    <table class="tbl"><thead><tr><th>Section</th><th>Level</th><th class="num">Answered</th><th class="num">Accuracy</th><th class="bar-col">Ability</th></tr></thead><tbody>
    ${secs.map((s) => `<tr><td>${esc(s.name)}</td><td>${lvChip(s.lv)}</td><td class="num">${s.n}</td><td class="num">${pct(s.n ? s.c / s.n : null)}</td>
      <td class="bar-col"><div class="abar" title="ability ${s.theta.toFixed(2)}"><i style="left:${abilityPos(s.theta)}%"></i></div></td></tr>`).join("")}
    </tbody></table>
    <p class="muted small">Ability bar: left = weak, middle = developing, right = strong. It moves after every answer and weighs hard questions more.</p>
  </section>
  ${weak.length ? `<section class="card"><h3>Weakest concepts</h3>
    <table class="tbl"><thead><tr><th>Concept</th><th>Subtopic</th><th class="num">Right</th><th class="num">Accuracy</th>${opts.self ? "<th></th>" : ""}</tr></thead><tbody>
    ${weak.map((c) => `<tr><td>${esc(c.concept)}</td><td>${esc(bank.subtopics.find((s) => s.code === c.sub)?.name || c.sub)}</td>
      <td class="num">${c.c}/${c.n}</td><td class="num">${pct(c.acc)}</td>${opts.self ? `<td><a class="btn btn-sm" href="#/practice?sub=${c.sub}">Practise</a></td>` : ""}</tr>`).join("")}
    </tbody></table></section>` : ""}
  <section class="card"><h3>Subtopics</h3>
    ${SECTIONS.filter((s) => subs.some((t) => t.code.startsWith(s.code))).map((s) => `
      <details class="subgrp" ${opts.openAll ? "open" : ""}><summary>${esc(s.name)} <span class="muted">${subs.filter((t) => t.code.startsWith(s.code) && t.n).length}/${subs.filter((t) => t.code.startsWith(s.code)).length} practised</span></summary>
      <table class="tbl"><thead><tr><th>Subtopic</th><th>Level</th><th class="num">Answered</th><th class="num">Accuracy</th><th>Last practised</th>${opts.self ? "<th></th>" : ""}</tr></thead><tbody>
      ${subs.filter((t) => t.code.startsWith(s.code)).map((t) => `<tr><td>${esc(t.name)}</td><td>${lvChip(t.lv)}</td><td class="num">${t.n}</td>
        <td class="num">${pct(t.n ? t.c / t.n : null)}</td><td>${t.last ? fmtDate(t.last) : "–"}</td>
        ${opts.self ? `<td><a class="btn btn-sm" href="#/practice?sub=${t.code}">Practise</a></td>` : ""}</tr>`).join("")}
      </tbody></table></details>`).join("")}
  </section>
  <section class="card"><h3>Recent tests</h3>${attemptsTable(recent)}</section>`;
}
function abilityPos(theta) { return Math.max(2, Math.min(98, 50 + theta * 22)); }

function timeSectionHTML(d) {
  const M = overallMetrics(d);
  const timed = M.perTest.filter((p) => p.a.mode !== "practice" && p.perMark);
  const row = (label, b) => `<tr><td>${label}</td><td class="num">${b.n}</td><td class="num">${pct(b.acc)}</td></tr>`;
  return `<section class="grid2">
    <div class="card"><h3>Time per mark in each timed test</h3>
      ${timed.length >= 2 ? '<div class="chart"><canvas id="ch-pace" aria-label="Seconds per mark in each timed test, with the GATE pace"></canvas></div>' : '<p class="muted">Appears after two timed tests.</p>'}
      <p class="muted small">GATE pace: 180 minutes for 100 marks ≈ ${PAR_PER_MARK} s per mark. Below the GATE pace line = faster than the real exam requires.</p></div>
    <div class="card"><h3>Speed and accuracy</h3>
      <table class="tbl"><thead><tr><th>Time taken on a question</th><th class="num">Answers</th><th class="num">Accuracy</th></tr></thead><tbody>
        ${row("Quick (under 0.4× usual time)", M.fast)}${row("Normal (0.4× to 1.5×)", M.normal)}${row("Long (over 1.5×)", M.slow)}</tbody></table>
      <table class="tbl" style="margin-top:12px"><thead><tr><th>Type</th><th class="num">Answers</th><th class="num">Accuracy</th><th class="num">Avg time</th></tr></thead><tbody>
        ${M.byType.map((t) => `<tr><td>${t.t}</td><td class="num">${t.n}</td><td class="num">${pct(t.acc)}</td><td class="num">${t.avg == null ? "–" : fmtDuration(t.avg)}</td></tr>`).join("")}</tbody></table>
      <p class="muted small">"Usual time" is the GATE pace for the question's marks: 1.8 min for a 1-mark, 3.6 min for a 2-mark question.</p></div>
  </section>`;
}

export function drawDashboard(d) {
  const M = overallMetrics(d);
  const timed = M.perTest.filter((p) => p.a.mode !== "practice" && p.perMark);
  if (timed.length >= 2) lineChart($("#ch-pace"), {
    labels: timed.map((p, i) => String(i + 1)),
    datasets: [{ label: "Seconds per mark", data: timed.map((p) => Math.round(p.perMark)) }, { label: "GATE pace", data: timed.map(() => PAR_PER_MARK) }],
    yMin: 0, yTitle: "seconds per mark",
  });
  const h = d.history;
  if (h.length < 2) return;
  const labels = h.map((x, i) => `${i + 1}`);
  lineChart($("#ch-proj"), { labels, datasets: [{ label: "Projected score", data: h.map((x) => +x.projected.toFixed(1)) }], yMin: 0, yMax: 85, yTitle: "marks out of 85" });
  lineChart($("#ch-acc"), { labels, datasets: [{ label: "Accuracy", data: h.map((x) => x.accuracy == null ? null : Math.round(x.accuracy * 100)) }], yMin: 0, yMax: 100, percent: true });
}

export const MODE_LABEL = { mock: "Full GATE mock", topic: "Topic test", practice: "Adaptive practice", mistakes: "Mistakes test", assigned: "Set by teacher" };
export function attemptsTable(list, showWho) {
  if (!list.length) return '<p class="muted">No tests yet.</p>';
  return `<table class="tbl"><thead><tr>${showWho ? "<th>Student</th>" : ""}<th>When</th><th>Test</th><th>Type</th><th class="num">Score</th><th class="num">Accuracy</th><th class="num">Time</th><th></th></tr></thead><tbody>
    ${list.map((a) => {
      const s = a.summary || {};
      return `<tr>${showWho ? `<td>${esc(showWho(a.user_id))}</td>` : ""}<td>${fmtDateTime(a.finished_at)}</td><td>${esc(a.title)}</td><td>${MODE_LABEL[a.mode] || a.mode}</td>
      <td class="num">${fmtMarks(a.score)} / ${fmtMarks(a.max_score)}</td><td class="num">${pct(s.attempted ? s.correct / s.attempted : null)}</td>
      <td class="num">${fmtDuration(a.duration_sec || 0)}</td><td><a class="btn btn-sm" href="#/result/${a.id}">Review</a></td></tr>`;
    }).join("")}</tbody></table>`;
}

// ---------------------------------------------------------------- Results
export async function resultView(id) {
  shell("", loading());
  let att = null, d = null;
  const owners = state.user.role === "teacher" ? state.profiles.filter((p) => p.role === "student").map((p) => p.id) : [state.user.id];
  for (const uid of owners) {
    const dd = await loadStudentData(uid);
    const a = dd.attempts.find((x) => x.id === id);
    if (a) { att = a; d = dd; break; }
  }
  if (!att) { shell("", `<div class="card">That test was not found. <a href="#/home">Back</a></div>`); return; }
  const resp = d.responses.filter((r) => r.attempt_id === id);
  const byQ = new Map(resp.map((r) => [r.question_id, r]));
  const before = d.history.slice(0, d.history.findIndex((h) => h.attempt.id === id));
  const afterIdx = d.history.findIndex((h) => h.attempt.id === id);
  const prevProj = before.length ? before[before.length - 1].projected : null;
  const thisProj = afterIdx >= 0 ? d.history[afterIdx].projected : null;
  // per-section abilities before and after this test
  const priorAttempts = d.attempts.filter((a) => String(a.finished_at) < String(att.finished_at));
  const priorResp = d.responses.filter((r) => priorAttempts.some((a) => a.id === r.attempt_id));
  const mBefore = replay(priorResp, priorAttempts, (q) => bank.get(q)).model;
  const incl = priorAttempts.concat([att]);
  const mAfter = replay(priorResp.concat(resp), incl, (q) => bank.get(q)).model;

  const qs = (att.question_ids || resp.map((r) => r.question_id)).map((qid) => bank.get(qid)).filter(Boolean);
  const attempted = resp.filter((r) => r.attempted), correct = attempted.filter((r) => r.is_correct);
  const negLost = resp.filter((r) => r.marks_awarded < 0).reduce((s, r) => s - r.marks_awarded, 0);
  const secRows = SECTIONS.map((s) => {
    const rs = resp.filter((r) => r.subtopic_code?.startsWith(s.code));
    if (!rs.length) return "";
    const at = rs.filter((r) => r.attempted), co = at.filter((r) => r.is_correct);
    const sc = rs.reduce((x, r) => x + r.marks_awarded, 0), mx = rs.reduce((x, r) => x + r.marks, 0);
    const lb = level(mBefore.secTheta(s.code), mBefore.sec[s.code]?.n || 0), la = level(mAfter.secTheta(s.code), mAfter.sec[s.code]?.n || 0);
    const dTh = mAfter.secTheta(s.code) - mBefore.secTheta(s.code);
    return `<tr><td>${esc(s.name)}</td><td class="num">${rs.length}</td><td class="num">${at.length}</td><td class="num">${co.length}</td>
      <td class="num">${fmtMarks(sc)} / ${mx}</td><td>${lvChip(lb)} → ${lvChip(la)} <small class="${dTh >= 0 ? "up" : "down"}">${dTh >= 0 ? "+" : ""}${dTh.toFixed(2)}</small></td></tr>`;
  }).join("");
  const byType = ["MCQ", "MSQ", "NAT"].map((t) => {
    const rs = resp.filter((r) => r.qtype === t);
    if (!rs.length) return "";
    const at = rs.filter((r) => r.attempted);
    const avg = rs.reduce((s, r) => s + (r.time_sec || 0), 0) / rs.length;
    return `<tr><td>${t}</td><td class="num">${rs.length}</td><td class="num">${at.length}</td><td class="num">${pct(at.length ? at.filter((r) => r.is_correct).length / at.length : null)}</td><td class="num">${fmtDuration(avg)}</td></tr>`;
  }).join("");
  const who = state.profiles.find((p) => p.id === att.user_id)?.name || "";
  const prevAtt = [...priorAttempts].reverse().find((a) => a.mode === att.mode && a.max_score);
  const fb = testFeedback(att, resp, { previousSame: prevAtt ? { label: MODE_LABEL[att.mode]?.toLowerCase() || "test", share: prevAtt.score / prevAtt.max_score } : null });
  const T = fb.timing;
  const ordered = qs.map((q) => byQ.get(q.id)).filter(Boolean);

  shell("", `
  <div class="pagehead"><div><h1>${esc(att.title)}</h1><p class="muted">${state.user.role === "teacher" ? esc(who) + " · " : ""}${MODE_LABEL[att.mode] || att.mode} · ${fmtDateTime(att.finished_at)} · ${fmtDuration(att.duration_sec || 0)}${att.summary?.timeUp ? " · time ran out" : ""}</p></div>
    <a class="btn" href="${state.user.role === "teacher" ? "#/teacher" : "#/home"}">Back</a></div>
  <section class="kpis">
    <div class="kpi"><span>Score</span><b>${fmtMarks(att.score)}<i>/${fmtMarks(att.max_score)}</i></b><small>${negLost ? `lost ${fmtMarks(negLost)} to negative marking` : "no negative marks"}</small></div>
    <div class="kpi"><span>Correct</span><b>${correct.length}<i>/${resp.length}</i></b><small>${attempted.length - correct.length} wrong · ${resp.length - attempted.length} not attempted</small></div>
    <div class="kpi"><span>Accuracy</span><b>${pct(attempted.length ? correct.length / attempted.length : null)}</b><small>of the questions attempted</small></div>
    <div class="kpi"><span>Projected GATE score</span><b>${thisProj == null ? "–" : thisProj.toFixed(1)}<i>/85</i></b><small>${prevProj == null ? "first test" : `${thisProj - prevProj >= 0 ? "▲" : "▼"} ${Math.abs(thisProj - prevProj).toFixed(1)} from before this test`}</small></div>
  </section>
  <section class="card"><h3>Feedback on this test</h3>${notesHTML(fb.notes, state.user.role === "student")}</section>
  <section class="card"><h3>Time taken per question</h3>
    <div class="tstats">
      <div><span>Time used</span><b>${fmtDuration(T.used)}</b>${T.allowed ? `<small>of ${fmtDuration(T.allowed)}</small>` : ""}</div>
      <div><span>Per mark</span><b>${Math.round(T.perMark)} s</b><small>GATE pace ≈ ${PAR_PER_MARK} s</small></div>
      <div><span>On correct answers</span><b>${fmtDuration(T.onRight)}</b></div>
      <div><span>On wrong answers</span><b>${fmtDuration(T.onWrong)}</b></div>
      <div><span>On unanswered</span><b>${fmtDuration(T.onSkip)}</b></div>
    </div>
    <div class="chart tall"><canvas id="ch-qtime" aria-label="Seconds spent on each question, with the GATE pace for its marks"></canvas></div>
    ${T.bySection.length > 1 ? `<table class="tbl"><thead><tr><th>Section</th><th class="num">Time</th><th class="num">Share of time</th><th class="num">Share of marks</th><th class="num">Marks scored</th></tr></thead><tbody>
      ${T.bySection.map((s) => `<tr><td>${esc(s.name)}</td><td class="num">${fmtDuration(s.time)}</td><td class="num">${pct(s.timeShare)}</td><td class="num">${pct(s.markShare)}</td><td class="num">${fmtMarks(s.got)} / ${s.marks}</td></tr>`).join("")}
      </tbody></table>` : ""}
  </section>
  <section class="grid2">
    <div class="card"><h3>By section</h3><table class="tbl"><thead><tr><th>Section</th><th class="num">Qs</th><th class="num">Attempted</th><th class="num">Correct</th><th class="num">Marks</th><th>Level before → after</th></tr></thead><tbody>${secRows}</tbody></table></div>
    <div class="card"><h3>By question type</h3><table class="tbl"><thead><tr><th>Type</th><th class="num">Qs</th><th class="num">Attempted</th><th class="num">Accuracy</th><th class="num">Avg time</th></tr></thead><tbody>${byType}</tbody></table></div>
  </section>
  <section class="card"><div class="rev-head"><h3>Question review</h3>
    <div class="seg" role="group" aria-label="Filter questions">
      <button data-f="all" class="on">All</button><button data-f="wrong">Wrong</button><button data-f="skip">Not attempted</button><button data-f="right">Correct</button></div></div>
    <div id="rev">${qs.map((q, i) => reviewCard(q, byQ.get(q.id), i + 1)).join("")}</div>
  </section>`);
  barWithLine($("#ch-qtime"), {
    labels: ordered.map((r, i) => `Q${i + 1}`), bars: ordered.map((r) => r.time_sec || 0), barLabel: "Seconds spent",
    line: ordered.map((r) => par(r)), lineLabel: "GATE pace for its marks", yTitle: "seconds",
    tooltipExtra: (i) => { const r = ordered[i]; return `${r.question_id} · ${!r.attempted ? "not attempted" : r.is_correct ? "correct" : "wrong"}${r.visits > 1 ? ` · opened ${r.visits}×` : ""}`; },
  });
  $$(".seg button").forEach((b) => b.onclick = () => {
    $$(".seg button").forEach((x) => x.classList.toggle("on", x === b));
    $$("#rev .rq").forEach((c) => { c.hidden = b.dataset.f !== "all" && c.dataset.st !== b.dataset.f; });
  });
  wireFlags();
}

export function reviewCard(q, r, n) {
  const resp = r?.response || "";
  const st = !r || !r.attempted ? "skip" : r.is_correct ? "right" : "wrong";
  const badge = { skip: "Not attempted", right: "Correct", wrong: "Wrong" }[st];
  const mine = q.type === "MSQ" ? resp.split(";") : [resp];
  const correct = q.type === "MSQ" ? q.answer.split(";") : [q.answer];
  const opts = q.type === "NAT" ? "" : `<ol class="ropts">${q.options.map((o, k) => {
    const L = "ABCD"[k];
    const cls = [correct.includes(L) ? "ok" : "", mine.includes(L) ? "mine" : ""].join(" ");
    return `<li class="${cls}"><b>(${L})</b> ${richText(o)}${mine.includes(L) ? '<span class="tag">your choice</span>' : ""}</li>`;
  }).join("")}</ol>`;
  return `<article class="rq" data-st="${st}">
    <header><b>Q${n}</b><span class="st st-${st}">${badge}</span>
      <span class="muted">${esc(q.subtopic)} · ${q.type} · ${q.marks} mark${q.marks > 1 ? "s" : ""}${r ? ` · ${fmtMarks(r.marks_awarded)} awarded · ${fmtDuration(r.time_sec || 0)}${(r.time_sec || 0) > 2.2 * q.marks * PAR_PER_MARK ? " (long)" : ""}${r.visits > 1 ? ` · opened ${r.visits}×` : ""}${r.first_response && r.first_response !== r.response ? ` · first answer ${esc(r.first_response.replace(/;/g, ", "))}, changed` : ""}${r.marked ? " · left marked for review" : ""}` : ""}</span>
      <button class="link flag" data-q="${q.id}">Report a problem</button></header>
    <div class="stem">${richText(q.question)}</div>${opts}
    <p class="ans">${q.type === "NAT" ? `Your answer: <b>${esc(resp || "–")}</b> · ` : ""}Correct answer: <b>${esc(answerText(q))}</b> <span class="muted small">${q.id}</span></p>
    <div class="sol"><b>Solution.</b> ${richText(q.solution)}</div>
  </article>`;
}

export function wireFlags(root = document) {
  $$(".flag", root).forEach((b) => b.onclick = async () => {
    const res = await modal("Report a problem with " + b.dataset.q,
      `<form><label class="fld">What looks wrong?<textarea name="note" rows="3" placeholder="e.g. the answer key looks wrong, the question is unclear"></textarea></label></form>`,
      [{ label: "Cancel", value: false }, { label: "Send to teacher", cls: "btn-primary", value: true }]);
    if (!res) return;
    await db.addFlag(b.dataset.q, res.data.note || "", state.user.id);
    toast("Sent. Thanks!", "ok");
    b.textContent = "Reported";
    b.disabled = true;
  });
}

// ---------------------------------------------------------------- Saving a finished test
export function buildRows(st, user) {
  const responses = st.order.map((id) => {
    const q = bank.get(id);
    const resp = st.answers[id] || "";
    return {
      attempt_id: st.id, user_id: user.id, question_id: id, section: q.section, subtopic_code: q.subtopic_code,
      concept: q.concept, qtype: q.type, marks: q.marks, response: resp, attempted: resp !== "",
      is_correct: resp !== "" && isCorrect(q, resp), marks_awarded: marksFor(q, resp), time_sec: Math.round(st.time[id] || 0),
      answered_at: st.finishedAt,
      visits: st.visits?.[id] ?? 1, changes: st.changes?.[id] ?? 0,
      first_response: st.first?.[id] ?? (resp || null), marked: !!st.marked?.[id],
    };
  });
  const score = responses.reduce((s, r) => s + r.marks_awarded, 0);
  const max = responses.reduce((s, r) => s + r.marks, 0);
  const attempted = responses.filter((r) => r.attempted);
  const started = st.startedAt ? new Date(st.startedAt).getTime() : Date.now();
  const attempt = {
    id: st.id, user_id: user.id, mode: st.mode, title: st.title, config: st.config, question_ids: st.order,
    assigned_test_id: st.assigned_test_id, started_at: st.startedAt, finished_at: st.finishedAt,
    duration_sec: Math.min(Math.round((Date.now() - started) / 1000), (st.minutes || 9999) * 60),
    score: Math.round(score * 100) / 100, max_score: max,
    summary: {
      attempted: attempted.length, correct: attempted.filter((r) => r.is_correct).length, total: responses.length, timeUp: !!st.timeUp,
      allowed_sec: st.minutes ? st.minutes * 60 : null, unvisited: st.unvisited?.length || 0,
    },
  };
  return { attempt, responses };
}
export { sectionOf, fmtDate };
