// Builds tests from the bank, using what each student has already seen and their ability.
import { bank, MOCK_BLUEPRINT, GA_BLUEPRINT, TYPE_SHARE, sectionOf } from "./bank.js";
import { pCorrect } from "./ability.js";

export const MIN_PER_MARK = 1.8; // GATE pace: 180 minutes for 100 marks

// What the student has done with each question: {n, lastCorrect, lastAt}
export function seenMap(responses) {
  const m = new Map();
  const sorted = [...responses].sort((a, b) => String(a.answered_at).localeCompare(String(b.answered_at)));
  for (const r of sorted) {
    const s = m.get(r.question_id) || { n: 0, lastCorrect: null, lastAt: null, attempted: 0 };
    s.n += 1;
    if (r.attempted) { s.attempted += 1; s.lastCorrect = !!r.is_correct; }
    s.lastAt = r.answered_at;
    m.set(r.question_id, s);
  }
  return m;
}

function scoreCandidate(q, ctx, targetTheta) {
  let s = Math.random() * 0.8;
  const info = ctx.seen.get(q.id);
  if (!info) s += 3;
  else {
    s += info.lastCorrect === false ? 1 : info.lastCorrect === null ? 0.5 : -2;
    if (info.lastAt && Date.now() - new Date(info.lastAt).getTime() < 3 * 864e5) s -= 1.5;
  }
  const ck = q.subtopic_code + "|" + q.concept;
  s -= 2.5 * (ctx.usedConcepts.get(ck) || 0);
  if (targetTheta != null) s -= Math.abs(pCorrect(targetTheta, q) - 0.6) * 3;
  return s;
}

function take(pool, ctx, filter, targetTheta) {
  let best = null, bestS = -Infinity;
  for (const q of pool) {
    if (ctx.used.has(q.id) || !filter(q)) continue;
    const s = scoreCandidate(q, ctx, targetTheta);
    if (s > bestS) { bestS = s; best = q; }
  }
  if (best) {
    ctx.used.add(best.id);
    const ck = best.subtopic_code + "|" + best.concept;
    ctx.usedConcepts.set(ck, (ctx.usedConcepts.get(ck) || 0) + 1);
    ctx.typeCount[best.type] = (ctx.typeCount[best.type] || 0) + 1;
  }
  return best;
}

function newCtx(seen) {
  return { seen, used: new Set(), usedConcepts: new Map(), typeCount: { MCQ: 0, MSQ: 0, NAT: 0 } };
}
// Which type is most behind its target share so far.
function typeOrder(ctx, allowed) {
  const total = Object.values(ctx.typeCount).reduce((a, b) => a + b, 0) + 1;
  return [...allowed].sort((a, b) => (ctx.typeCount[a] / total - TYPE_SHARE[a]) - (ctx.typeCount[b] / total - TYPE_SHARE[b]));
}
function pickSlot(pool, ctx, marks, allowedTypes, theta) {
  for (const t of typeOrder(ctx, allowedTypes)) {
    const q = take(pool, ctx, (x) => x.type === t && (marks == null || x.marks === marks), theta);
    if (q) return q;
  }
  return take(pool, ctx, (x) => marks == null || x.marks === marks, theta)
    || take(pool, ctx, () => true, theta);
}
const gateOrder = (qs) => [...qs.filter((q) => q.marks === 1), ...qs.filter((q) => q.marks === 2)];

// ---------------------------------------------------------------- Topic test
// opts: {subtopics: [codes], count, difficulty: auto|medium|hard|mixed, types: [..]}
export function buildTopicTest(opts, model, seen) {
  const ctx = newCtx(seen);
  const subs = opts.subtopics.length ? opts.subtopics : bank.subtopics.map((s) => s.code);
  const pools = Object.fromEntries(subs.map((c) => [c, bank.all.filter((q) => q.subtopic_code === c)]));
  const types = opts.types?.length ? opts.types : ["MCQ", "MSQ", "NAT"];
  const out = [];
  let guard = 0;
  // shuffle subtopic order, then round-robin
  const order = [...subs].sort(() => Math.random() - 0.5);
  while (out.length < opts.count && guard++ < opts.count * 4) {
    const code = order[out.length % order.length];
    const theta = model.thetaFor(code);
    let marks = null;
    if (opts.difficulty === "medium") marks = 1;
    else if (opts.difficulty === "hard") marks = 2;
    else if (opts.difficulty === "mixed") marks = Math.random() < 0.45 ? 1 : 2;
    else marks = Math.random() < Math.min(0.85, Math.max(0.3, 1 / (1 + Math.exp(-1.5 * theta)))) ? 2 : 1;
    const q = pickSlot(pools[code], ctx, marks, types, opts.difficulty === "auto" ? theta : null);
    if (q) out.push(q);
  }
  return gateOrder(out).map((q) => q.id);
}

// ------------------------------------------------------------ Full GATE mock
export function buildMock(model, seen) {
  const ctx = newCtx(seen);
  const ga = bank.inSection("GA");
  const includeGA = ga.filter((q) => q.marks === 1).length >= GA_BLUEPRINT[0] && ga.filter((q) => q.marks === 2).length >= GA_BLUEPRINT[1];
  const gaQs = [];
  if (includeGA) {
    for (const [count, marks] of [[GA_BLUEPRINT[0], 1], [GA_BLUEPRINT[1], 2]]) {
      for (let i = 0; i < count; i++) gaQs.push(pickSlot(ga, ctx, marks, ["MCQ"], null)); // real GA questions are MCQs
    }
  }
  const core = [];
  for (const [code, [ones, twos]] of Object.entries(MOCK_BLUEPRINT)) {
    const pool = bank.inSection(code);
    for (let i = 0; i < ones; i++) core.push(pickSlot(pool, ctx, 1, ["MCQ", "MSQ", "NAT"], null));
    for (let i = 0; i < twos; i++) core.push(pickSlot(pool, ctx, 2, ["MCQ", "MSQ", "NAT"], null));
  }
  const shuffle = (a) => a.filter(Boolean).sort(() => Math.random() - 0.5);
  const coreOrdered = gateOrder(shuffle(core));
  const sections = [];
  if (includeGA) sections.push({ name: "General Aptitude", ids: gateOrder(gaQs.filter(Boolean)).map((q) => q.id) });
  sections.push({ name: "Data Science and Artificial Intelligence", ids: coreOrdered.map((q) => q.id) });
  return { sections, minutes: includeGA ? 180 : 150, includeGA };
}

// -------------------------------------------------------------- Mistakes
export function buildMistakes(responses, count) {
  const latest = new Map();
  const sorted = [...responses].sort((a, b) => String(a.answered_at).localeCompare(String(b.answered_at)));
  for (const r of sorted) if (r.attempted) latest.set(r.question_id, r);
  const wrong = [...latest.values()].filter((r) => !r.is_correct && bank.all.some((q) => q.id === r.question_id));
  wrong.sort((a, b) => String(b.answered_at).localeCompare(String(a.answered_at)));
  const ids = wrong.slice(0, count).map((r) => r.question_id);
  return gateOrder(ids.map((id) => bank.get(id))).map((q) => q.id);
}

// ------------------------------------------------------- Adaptive practice
// Picks one question at a time: weaker and less-practised subtopics come up more,
// and the question is chosen so the student has about a 60% chance of getting it.
export function nextAdaptive(model, seen, session, allowedSubs) {
  const subs = (allowedSubs?.length ? allowedSubs : bank.subtopics.map((s) => s.code))
    .filter((c) => bank.all.some((q) => q.subtopic_code === c && !session.used.has(q.id)));
  if (!subs.length) return null;
  const weights = subs.map((c) => {
    const st = model.sub[c];
    const theta = model.thetaFor(c);
    let w = Math.exp(-0.9 * theta) * (1 + 2 / (1 + (st?.n || 0)));
    if (subs.length > 1 && c === session.lastSub) w *= 0.25;
    return w;
  });
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  let code = subs[subs.length - 1];
  for (let i = 0; i < subs.length; i++) { r -= weights[i]; if (r <= 0) { code = subs[i]; break; } }
  const ctx = { seen, used: session.used, usedConcepts: session.usedConcepts, typeCount: session.typeCount };
  const q = take(bank.all.filter((x) => x.subtopic_code === code), ctx, () => true, model.thetaFor(code));
  if (q) session.lastSub = code;
  return q;
}
export function newPracticeSession() {
  return { used: new Set(), usedConcepts: new Map(), typeCount: { MCQ: 0, MSQ: 0, NAT: 0 }, lastSub: null };
}

export function minutesFor(ids) {
  const marks = ids.reduce((s, id) => s + (bank.get(id)?.marks || 1), 0);
  return Math.max(5, Math.ceil(marks * MIN_PER_MARK));
}
export { sectionOf };
