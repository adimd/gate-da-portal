// Time metrics and written feedback, after each test and across all tests.
// Every note is worked out from the stored answers: time per question, answer
// changes, review marks, negative marks, near-miss NAT values, MSQ patterns, topics.
import { bank, SECTIONS, sectionOf, normMSQ } from "./bank.js";
import { level } from "./ability.js";
import { fmtDuration, fmtMarks, pct, esc } from "./ui.js";

export const PAR_PER_MARK = 108; // seconds: GATE gives 180 min for 100 marks
export const par = (r) => (r.marks || 1) * PAR_PER_MARK;

// ---------------------------------------------------------------- one test
export function testTiming(att, resp) {
  const used = resp.reduce((s, r) => s + (r.time_sec || 0), 0);
  const marks = resp.reduce((s, r) => s + (r.marks || 0), 0);
  const attempted = resp.filter((r) => r.attempted);
  const onRight = resp.filter((r) => r.is_correct).reduce((s, r) => s + (r.time_sec || 0), 0);
  const onWrong = attempted.filter((r) => !r.is_correct).reduce((s, r) => s + (r.time_sec || 0), 0);
  const onSkip = resp.filter((r) => !r.attempted).reduce((s, r) => s + (r.time_sec || 0), 0);
  const perMark = marks ? used / marks : 0;
  const sinks = [...resp].filter((r) => (r.time_sec || 0) > 2.2 * par(r)).sort((a, b) => b.time_sec - a.time_sec);
  const rushed = attempted.filter((r) => !r.is_correct && (r.time_sec || 0) < 0.35 * par(r));
  const bySection = SECTIONS.map((s) => {
    const rs = resp.filter((r) => r.subtopic_code?.startsWith(s.code));
    if (!rs.length) return null;
    const t = rs.reduce((x, r) => x + (r.time_sec || 0), 0), m = rs.reduce((x, r) => x + r.marks, 0);
    return { name: s.name, short: s.short, time: t, marks: m, timeShare: used ? t / used : 0, markShare: marks ? m / marks : 0,
      got: rs.reduce((x, r) => x + r.marks_awarded, 0) };
  }).filter(Boolean);
  return { used, marks, perMark, onRight, onWrong, onSkip, sinks, rushed, bySection, allowed: att.summary?.allowed_sec || null };
}

function near(q, resp) {
  // NAT answer within 5% of the key but outside the accepted range
  const v = parseFloat(resp);
  if (!Number.isFinite(v)) return false;
  const a = String(q.answer);
  const target = a.includes(" to ") ? a.split(" to ").map(Number).reduce((x, y) => (x + y) / 2) : Number(a);
  return target !== 0 && Math.abs(v - target) / Math.abs(target) <= 0.05;
}

// notes: [{kind: good|warn|tip, title, text}]
export function testFeedback(att, resp, ctx = {}) {
  const notes = [];
  const T = testTiming(att, resp);
  const attempted = resp.filter((r) => r.attempted);
  const correct = attempted.filter((r) => r.is_correct);
  const acc = attempted.length ? correct.length / attempted.length : 0;
  const mcqs = attempted.filter((r) => r.qtype === "MCQ");
  const mcqWrong = mcqs.filter((r) => !r.is_correct);
  const neg = -resp.filter((r) => r.marks_awarded < 0).reduce((s, r) => s + r.marks_awarded, 0);
  const isTimed = att.mode !== "practice";

  // 1. overall
  if (att.max_score) {
    const share = att.score / att.max_score;
    const prev = ctx.previousSame;
    let txt = `You scored ${fmtMarks(att.score)} of ${fmtMarks(att.max_score)} (${pct(share)}), answering ${attempted.length} of ${resp.length} questions with ${pct(acc)} accuracy.`;
    if (prev) txt += ` Your previous ${prev.label} was ${pct(prev.share)}: ${share >= prev.share ? "an improvement of" : "down by"} ${Math.abs(Math.round((share - prev.share) * 100))} points.`;
    notes.push({ kind: share >= 0.6 ? "good" : share >= 0.35 ? "tip" : "warn", title: "Result", text: txt });
  }

  // 2. negative marking
  if (mcqWrong.length >= 2 && neg >= 1) {
    const mAcc = mcqs.length ? (mcqs.length - mcqWrong.length) / mcqs.length : 0;
    notes.push({ kind: "warn", title: "Negative marking",
      text: `You lost ${fmtMarks(neg)} mark${neg === 1 ? "" : "s"} on ${mcqWrong.length} wrong MCQs (MCQ accuracy ${pct(mAcc)}). ` +
        (mAcc < 0.5 ? "Answer an MCQ only when you can rule out at least two options; a blind guess loses marks on average." :
          "Your MCQ accuracy is good, so keep attempting, but slow down on the ones you get wrong: they cost a third of their marks each.") });
  } else if (mcqs.length >= 4 && !mcqWrong.length) {
    notes.push({ kind: "good", title: "No negative marks", text: `All ${mcqs.length} MCQs you answered were right. You could afford to attempt a few more.` });
  }

  // 3. pace (timed tests)
  if (isTimed && T.marks) {
    const ratio = T.perMark / PAR_PER_MARK;
    const unatt = resp.length - attempted.length;
    if (att.summary?.timeUp && unatt) {
      notes.push({ kind: "warn", title: "Ran out of time", text: `Time ran out with ${unatt} question${unatt > 1 ? "s" : ""} unanswered. Do a first pass answering everything you can quickly, then return to the hard ones.` });
    } else if (ratio > 1.25) {
      notes.push({ kind: "warn", title: "Pace", text: `You averaged ${Math.round(T.perMark)} s per mark; the GATE pace is about ${PAR_PER_MARK} s (1.8 min) per mark. At this speed a full paper would need about ${Math.round(ratio * 180)} minutes.` });
    } else if (ratio < 0.6 && acc < 0.6) {
      notes.push({ kind: "warn", title: "Rushing", text: `You used only ${Math.round(T.perMark)} s per mark, well under the GATE pace of ${PAR_PER_MARK} s, and accuracy was ${pct(acc)}. You have time to read each question twice.` });
    } else if (T.allowed && T.used < 0.7 * T.allowed && unatt >= 2) {
      notes.push({ kind: "tip", title: "Time left over", text: `You finished with ${fmtDuration(T.allowed - T.used)} unused but left ${unatt} questions unanswered. Use spare time on the NAT and MSQ questions you skipped: they have no negative marks.` });
    } else {
      notes.push({ kind: "good", title: "Pace", text: `Good pacing: ${Math.round(T.perMark)} s per mark against a GATE pace of ${PAR_PER_MARK} s.` });
    }
  }

  // 4. time sinks and rushed mistakes
  if (T.sinks.length) {
    const lost = T.sinks.filter((r) => !r.is_correct);
    notes.push({ kind: lost.length ? "warn" : "tip", title: "Time sinks",
      text: `${T.sinks.length} question${T.sinks.length > 1 ? "s" : ""} took more than twice the usual time (longest ${fmtDuration(T.sinks[0].time_sec)} on ${T.sinks[0].question_id})` +
        (lost.length ? `, and ${lost.length} of them still went wrong or unanswered. Set yourself a limit, about 4 minutes for a 1-mark and 7 for a 2-mark question, then mark it for review and move on.` : ", but you got them right.") });
  }
  if (T.rushed.length >= 2) {
    notes.push({ kind: "warn", title: "Careless errors",
      text: `${T.rushed.length} wrong answers took under a third of the usual time (${T.rushed.slice(0, 5).map((r) => r.question_id).join(", ")}). These are likely misreads: underline what is being asked before answering.` });
  }

  // 5. answer changes
  const changed = attempted.filter((r) => r.first_response != null && r.first_response !== r.response);
  if (changed.length) {
    const q = (r) => bank.get(r.question_id);
    const toWrong = changed.filter((r) => q(r) && !r.is_correct && isRight(q(r), r.first_response)).length;
    const toRight = changed.filter((r) => r.is_correct).length;
    if (toWrong > toRight) notes.push({ kind: "warn", title: "Second-guessing", text: `You changed ${changed.length} answers: ${toWrong} went from right to wrong, only ${toRight} from wrong to right. Change an answer only when you find a concrete error in your first working.` });
    else if (toRight) notes.push({ kind: "good", title: "Reviewing answers", text: `Your review paid off: ${toRight} changed answer${toRight > 1 ? "s" : ""} went from wrong to right${toWrong ? `, ${toWrong} the other way` : ""}.` });
  }

  // 6. marked / unvisited
  const markedOpen = resp.filter((r) => r.marked && !r.attempted).length;
  if (markedOpen) notes.push({ kind: "tip", title: "Marked for review", text: `${markedOpen} question${markedOpen > 1 ? "s were" : " was"} marked for review but never answered. Before submitting, open the palette and clear every purple question.` });
  if (att.summary?.unvisited >= 3) notes.push({ kind: "tip", title: "Unseen questions", text: `${att.summary.unvisited} questions were never even opened. Easy marks may have been among them: skim the whole paper once early on.` });

  // 7. NAT and MSQ patterns
  const natNear = attempted.filter((r) => r.qtype === "NAT" && !r.is_correct && bank.get(r.question_id) && near(bank.get(r.question_id), r.response));
  if (natNear.length) notes.push({ kind: "tip", title: "Numerical answers", text: `${natNear.length} NAT answer${natNear.length > 1 ? "s were" : " was"} within 5% of the key but outside the accepted range (${natNear.map((r) => r.question_id).join(", ")}). Keep full precision until the last step and round only as the question asks.` });
  const msqW = attempted.filter((r) => r.qtype === "MSQ" && !r.is_correct && bank.get(r.question_id));
  if (msqW.length) {
    const sub = msqW.filter((r) => isSubset(r.response, bank.get(r.question_id).answer)).length;
    const sup = msqW.filter((r) => isSubset(bank.get(r.question_id).answer, r.response)).length;
    notes.push({ kind: "tip", title: "MSQ", text: `${msqW.length} MSQ${msqW.length > 1 ? "s" : ""} wrong` + (sub ? `; in ${sub} you missed a correct option` : "") + (sup ? `; in ${sup} you added an extra one` : "") +
      ". MSQ gives marks only for the exact set, so judge each option on its own as true or false." });
  }

  // 8. topics
  const bySub = new Map();
  for (const r of resp) {
    const s = bySub.get(r.subtopic_code) || { n: 0, c: 0 };
    s.n++; if (r.is_correct) s.c++;
    bySub.set(r.subtopic_code, s);
  }
  const weak = [...bySub.entries()].filter(([, s]) => s.n >= 2 && s.c / s.n < 0.34).sort((a, b) => a[1].c / a[1].n - b[1].c / b[1].n).slice(0, 3);
  const strong = [...bySub.entries()].filter(([, s]) => s.n >= 2 && s.c === s.n).slice(0, 3);
  const nm = (c) => bank.subtopics.find((s) => s.code === c)?.name || c;
  if (weak.length) notes.push({ kind: "warn", title: "Topics to revise", text: weak.map(([c, s]) => `${nm(c)} (${s.c}/${s.n})`).join(", ") + ".", practise: weak.map(([c]) => c) });
  if (strong.length) notes.push({ kind: "good", title: "Solid topics", text: strong.map(([c, s]) => `${nm(c)} (${s.c}/${s.n})`).join(", ") + "." });
  return { notes, timing: T };
}
function isRight(q, resp) {
  if (!resp) return false;
  if (q.type === "MCQ") return resp === q.answer;
  if (q.type === "MSQ") return normMSQ(resp) === normMSQ(q.answer);
  const v = parseFloat(resp), a = String(q.answer);
  if (a.includes(" to ")) { const [lo, hi] = a.split(" to ").map(Number); return v >= lo && v <= hi; }
  return Math.abs(v - Number(a)) < 1e-9;
}
const isSubset = (a, b) => { const A = normMSQ(a).split(";"), B = normMSQ(b).split(";"); return A.length < B.length && A.every((x) => B.includes(x)); };

// ---------------------------------------------------------------- across all tests
export function overallMetrics(d) {
  const timed = d.attempts.filter((a) => a.mode !== "practice");
  const byA = new Map();
  for (const r of d.responses) { if (!byA.has(r.attempt_id)) byA.set(r.attempt_id, []); byA.get(r.attempt_id).push(r); }
  const perTest = d.attempts.map((a) => {
    const rs = byA.get(a.id) || [];
    const marks = rs.reduce((s, r) => s + r.marks, 0), time = rs.reduce((s, r) => s + (r.time_sec || 0), 0);
    const neg = -rs.filter((r) => r.marks_awarded < 0).reduce((s, r) => s + r.marks_awarded, 0);
    return { a, perMark: marks ? time / marks : null, neg, n: rs.length };
  });
  const answered = d.responses.filter((r) => r.attempted);
  const bucket = (lo, hi) => {
    const rs = answered.filter((r) => { const x = (r.time_sec || 0) / par(r); return x >= lo && x < hi; });
    return { n: rs.length, acc: rs.length ? rs.filter((r) => r.is_correct).length / rs.length : null };
  };
  const byType = ["MCQ", "MSQ", "NAT"].map((t) => {
    const rs = answered.filter((r) => r.qtype === t);
    return { t, n: rs.length, acc: rs.length ? rs.filter((r) => r.is_correct).length / rs.length : null,
      avg: rs.length ? rs.reduce((s, r) => s + (r.time_sec || 0), 0) / rs.length : null };
  });
  const avgTime = answered.length ? answered.reduce((s, r) => s + (r.time_sec || 0), 0) / answered.length : null;
  return { perTest, fast: bucket(0, 0.4), normal: bucket(0.4, 1.5), slow: bucket(1.5, 99), byType, avgTime, timedCount: timed.length };
}

export function overallFeedback(d) {
  const notes = [];
  const M = overallMetrics(d);
  const answered = d.responses.filter((r) => r.attempted);
  if (answered.length < 15) return [{ kind: "tip", title: "Getting started", text: "Feedback appears after about 15 answered questions. A topic test or a practice session is a good start." }];
  const h = d.history;
  if (h.length >= 3) {
    const first = h[Math.max(0, h.length - 6)], last = h[h.length - 1];
    const dlt = last.projected - first.projected;
    notes.push({ kind: dlt >= 1 ? "good" : dlt <= -1 ? "warn" : "tip", title: "Trend",
      text: `Projected GATE score is ${last.projected.toFixed(1)}/85, ${dlt >= 0 ? "up" : "down"} ${Math.abs(dlt).toFixed(1)} over the last ${h.length - h.indexOf(first) - 1} tests.` });
  }
  const timedTests = M.perTest.filter((p) => p.a.mode !== "practice" && p.perMark);
  if (timedTests.length >= 2) {
    const recent = timedTests.slice(-3), avg = recent.reduce((s, p) => s + p.perMark, 0) / recent.length;
    notes.push({ kind: avg > 1.25 * PAR_PER_MARK ? "warn" : "good", title: "Pace",
      text: `Over your last ${recent.length} timed tests you spent ${Math.round(avg)} s per mark (GATE pace ≈ ${PAR_PER_MARK} s).` + (avg > 1.25 * PAR_PER_MARK ? " Practise timed topic tests to bring this down." : "") });
    const neg = recent.reduce((s, p) => s + p.neg, 0);
    if (neg >= 2) notes.push({ kind: "warn", title: "Negative marks", text: `${fmtMarks(neg)} marks lost to wrong MCQs in your last ${recent.length} timed tests. Guess only after eliminating two options.` });
  }
  if (M.fast.n >= 5 && M.normal.n >= 5 && M.fast.acc < M.normal.acc - 0.15) {
    notes.push({ kind: "warn", title: "Speed vs accuracy", text: `Answers given very quickly are right ${pct(M.fast.acc)} of the time, against ${pct(M.normal.acc)} at a normal pace. Your quick answers are costing marks.` });
  }
  if (M.slow.n >= 5 && M.slow.acc < 0.4) {
    notes.push({ kind: "tip", title: "Long questions", text: `When you spend more than 1.5× the usual time, you are right only ${pct(M.slow.acc)} of the time. Mark such questions for review and come back later.` });
  }
  const typeWeak = M.byType.filter((t) => t.n >= 6).sort((a, b) => a.acc - b.acc)[0];
  const typeStrong = M.byType.filter((t) => t.n >= 6).sort((a, b) => b.acc - a.acc)[0];
  if (typeWeak && typeStrong && typeStrong.acc - typeWeak.acc > 0.15) {
    notes.push({ kind: "tip", title: "Question types", text: `${typeWeak.t} accuracy is ${pct(typeWeak.acc)}, against ${pct(typeStrong.acc)} for ${typeStrong.t}.` +
      (typeWeak.t === "MSQ" ? " For MSQ, test each option separately; one wrong tick loses the whole question." : typeWeak.t === "NAT" ? " For NAT, carry full precision and check units and rounding." : " For MCQ, eliminate options before choosing.") });
  }
  const changed = answered.filter((r) => r.first_response != null && r.first_response !== r.response);
  if (changed.length >= 4) {
    const toRight = changed.filter((r) => r.is_correct).length;
    notes.push({ kind: toRight >= changed.length / 2 ? "good" : "warn", title: "Changing answers",
      text: `You changed ${changed.length} saved answers in total; ${toRight} ended up right.` + (toRight < changed.length / 2 ? " Your first answer is usually the better one." : "") });
  }
  // weakest subtopics with enough answers, and sections not yet practised
  const subs = bank.subtopics.map((s) => ({ ...s, st: d.model.sub[s.code] })).filter((s) => s.st && s.st.n >= 4)
    .map((s) => ({ ...s, theta: d.model.thetaFor(s.code) })).sort((a, b) => a.theta - b.theta).slice(0, 3);
  if (subs.length) notes.push({ kind: "warn", title: "Focus next on", text: subs.map((s) => `${s.name} (${level(s.theta, s.st.n).label.toLowerCase()}, ${s.st.c}/${s.st.n} right)`).join("; ") + ".", practise: subs.map((s) => s.code) });
  const untouched = SECTIONS.filter((s) => bank.subtopics.some((t) => t.code.startsWith(s.code)) && !answered.some((r) => r.subtopic_code?.startsWith(s.code)));
  if (untouched.length) notes.push({ kind: "tip", title: "Not practised yet", text: untouched.map((s) => s.name).join(", ") + "." });
  return notes;
}

const ICON = { good: "✓", warn: "!", tip: "→" };
export function notesHTML(notes, withPractice) {
  return `<ul class="notes">${notes.map((n) => `<li class="note note-${n.kind}"><span class="note-ic" aria-hidden="true">${ICON[n.kind]}</span>
    <div><b>${esc(n.title)}</b><span class="sr"> (${n.kind === "good" ? "strength" : n.kind === "warn" ? "needs attention" : "tip"})</span>. ${esc(n.text)}
    ${withPractice && n.practise ? `<div class="note-act">${n.practise.map((c) => `<a class="btn btn-sm" href="#/practice?sub=${c}">Practise ${esc(bank.subtopics.find((s) => s.code === c)?.name || c)}</a>`).join(" ")}</div>` : ""}</div></li>`).join("")}</ul>`;
}
export { sectionOf };
