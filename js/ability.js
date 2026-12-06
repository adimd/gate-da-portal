// Ability tracking.
//
// Each student has an ability number ("theta") overall, per section and per subtopic.
// Each question has a difficulty from its marks and type. After every answer,
// theta moves up or down by how surprising the result was (an Elo / Rasch-style
// update): a correct answer to a question the model thought hard raises theta a lot,
// a wrong answer to an easy one lowers it a lot. Guessing is allowed for: an MCQ
// can be right by luck one time in four. Unattempted questions carry no information.
//
// Theta is turned into a "projected GATE score": the marks out of 85 the student
// would be expected to get on a real-format paper (core sections only), playing
// sensibly (skipping MCQs they would more likely get wrong than right).
import { MOCK_BLUEPRINT, TYPE_SHARE, sectionOf } from "./bank.js";

const GUESS = { MCQ: 0.25, MSQ: 0.06, NAT: 0 };

export function qDifficulty(q) {
  return (q.marks === 2 ? 0.9 : 0) + (q.type === "MSQ" ? 0.35 : q.type === "NAT" ? 0.2 : 0);
}
export function pCorrect(theta, q) {
  const c = GUESS[q.type] ?? 0;
  return c + (1 - c) / (1 + Math.exp(-(theta - qDifficulty(q))));
}
const kFor = (n) => Math.max(0.08, 0.9 / Math.sqrt(1 + n));

export class AbilityModel {
  constructor() {
    this.all = { theta: 0, n: 0, c: 0 };
    this.sec = {};
    this.sub = {};
    this.concept = {};
  }
  secState(code) { return (this.sec[code] ||= { theta: this.all.theta, n: 0, c: 0 }); }
  subState(code) {
    const s = sectionOf(code).code;
    return (this.sub[code] ||= { theta: this.secTheta(s), n: 0, c: 0, last: null });
  }
  secTheta(code) {
    const s = this.sec[code];
    if (!s) return this.all.theta;
    const w = s.n / (s.n + 3);
    return w * s.theta + (1 - w) * this.all.theta;
  }
  // Best estimate for a subtopic: its own record, leaning on the section while thin.
  thetaFor(subCode) {
    const secCode = sectionOf(subCode).code;
    const prior = this.secTheta(secCode);
    const s = this.sub[subCode];
    if (!s) return prior;
    const w = s.n / (s.n + 4);
    return w * s.theta + (1 - w) * prior;
  }
  update(q, correct, when) {
    const y = correct ? 1 : 0;
    const secCode = sectionOf(q.subtopic_code).code;
    const levels = [
      [this.all, this.all.theta],
      [this.secState(secCode), this.secTheta(secCode)],
      [this.subState(q.subtopic_code), this.thetaFor(q.subtopic_code)],
    ];
    for (const [L, est] of levels) {
      const p = pCorrect(est, q);
      L.theta += kFor(L.n) * (y - p);
      L.n += 1;
      L.c += y;
    }
    this.sub[q.subtopic_code].last = when || null;
    const ck = q.subtopic_code + "|" + q.concept;
    const C = (this.concept[ck] ||= { sub: q.subtopic_code, concept: q.concept, n: 0, c: 0, lastWrong: null });
    C.n += 1;
    C.c += y;
    if (!correct) C.lastWrong = when || null;
  }
  // Expected marks out of 85 on a real-format paper.
  projected() {
    let total = 0;
    for (const [code, [ones, twos]] of Object.entries(MOCK_BLUEPRINT)) {
      const th = this.secTheta(code);
      for (const [count, marks] of [[ones, 1], [twos, 2]]) {
        for (const [type, share] of Object.entries(TYPE_SHARE)) {
          const p = pCorrect(th, { marks, type });
          const e = type === "MCQ" ? Math.max(0, p * marks - (1 - p) * marks / 3) : p * marks;
          total += count * share * e;
        }
      }
    }
    return total;
  }
}

export function level(theta, n) {
  if (!n || n < 4) return { label: "Not enough data", cls: "lv-none" };
  if (theta < -0.5) return { label: "Weak", cls: "lv-weak" };
  if (theta < 0.4) return { label: "Developing", cls: "lv-dev" };
  if (theta < 1.2) return { label: "Good", cls: "lv-good" };
  return { label: "Strong", cls: "lv-strong" };
}

// Replays every answer in time order. Returns the final model and a snapshot after
// each finished attempt (for the improvement charts).
export function replay(responses, attempts, getQ) {
  const model = new AbilityModel();
  const byAttempt = new Map();
  for (const r of responses) {
    if (!byAttempt.has(r.attempt_id)) byAttempt.set(r.attempt_id, []);
    byAttempt.get(r.attempt_id).push(r);
  }
  const history = [];
  const sorted = [...attempts].sort((a, b) => String(a.finished_at).localeCompare(String(b.finished_at)));
  for (const a of sorted) {
    const rs = byAttempt.get(a.id) || [];
    let att = 0, cor = 0;
    for (const r of rs) {
      if (!r.attempted) continue;
      const q = getQ(r.question_id) || { marks: r.marks, type: r.qtype, subtopic_code: r.subtopic_code, concept: r.concept };
      model.update(q, r.is_correct, a.finished_at);
      att++;
      if (r.is_correct) cor++;
    }
    history.push({
      attempt: a, date: a.finished_at, theta: model.all.theta, projected: model.projected(),
      accuracy: att ? cor / att : null, attempted: att,
    });
  }
  return { model, history };
}
