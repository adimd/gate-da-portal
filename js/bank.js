// The question bank: the JSON file in the repo plus questions added from the portal.
import { db } from "./db.js";

export const SECTIONS = [
  { code: "GA", name: "General Aptitude", short: "GA" },
  { code: "PS", name: "Probability and Statistics", short: "Prob & Stats" },
  { code: "LA", name: "Linear Algebra", short: "Linear Algebra" },
  { code: "CO", name: "Calculus and Optimization", short: "Calculus & Opt" },
  { code: "PD", name: "Programming, Data Structures and Algorithms", short: "Prog, DS & Algo" },
  { code: "DB", name: "Database Management and Warehousing", short: "DBMS & DW" },
  { code: "ML", name: "Machine Learning", short: "Machine Learning" },
  { code: "AI", name: "Artificial Intelligence", short: "AI" },
];
export const sectionOf = (subCode) => SECTIONS.find((s) => subCode.startsWith(s.code)) || { code: "XX", name: "Other", short: "Other" };

// Real-paper blueprint for the 85 core marks (from the 2024 and 2026 DA papers):
// [number of 1-mark questions, number of 2-mark questions] per section.
export const MOCK_BLUEPRINT = {
  PS: [6, 7], LA: [3, 3], CO: [2, 2], PD: [5, 6], DB: [3, 4], ML: [4, 5], AI: [2, 3],
};
export const GA_BLUEPRINT = [5, 5];
// Share of each type in a real paper (approximate).
export const TYPE_SHARE = { MCQ: 0.5, MSQ: 0.2, NAT: 0.3 };

export const bank = {
  all: [],          // active questions
  byId: new Map(),  // every question, including disabled (for reviewing old attempts)
  subtopics: [],    // [{code, name, section, count}]
  pyq: [],
  disabled: new Set(),
  custom: [],
  statusRows: [],

  async load() {
    const [base, pyq] = await Promise.all([
      fetch("data/questions.json").then((r) => r.json()),
      fetch("data/pyq.json").then((r) => r.json()).catch(() => []),
    ]);
    let custom = [], status = [];
    try { [custom, status] = await Promise.all([db.custom(), db.status()]); } catch (e) { console.warn(e); }
    this.custom = custom;
    this.statusRows = status;
    this.pyq = pyq;
    this.disabled = new Set(status.filter((s) => s.disabled).map((s) => s.question_id));
    this.byId = new Map();
    for (const q of base) this.byId.set(q.id, { ...q, source: "bank" });
    for (const q of custom) this.byId.set(q.id, { ...q, options: q.options || [], source: "portal", inactive: !q.active });
    this.all = [...this.byId.values()].filter((q) => !q.inactive && !this.disabled.has(q.id));
    const subs = new Map();
    for (const q of this.byId.values()) {
      if (!subs.has(q.subtopic_code)) subs.set(q.subtopic_code, { code: q.subtopic_code, name: q.subtopic, section: q.section, count: 0 });
    }
    for (const q of this.all) subs.get(q.subtopic_code).count++;
    this.subtopics = [...subs.values()].sort((a, b) => sectionOrder(a.code) - sectionOrder(b.code) || a.code.localeCompare(b.code));
    return this;
  },
  get(id) { return this.byId.get(id); },
  inSection(code) { return this.all.filter((q) => q.subtopic_code.startsWith(code)); },
  nextId(subCode) {
    let max = 0;
    for (const id of this.byId.keys()) {
      if (id.startsWith(subCode + "-")) max = Math.max(max, parseInt(id.split("-")[1], 10) || 0);
    }
    return `${subCode}-${String(max + 1).padStart(3, "0")}`;
  },
};
function sectionOrder(code) {
  const i = SECTIONS.findIndex((s) => code.startsWith(s.code));
  return i < 0 ? 99 : i;
}

// ----------------------------------------------------------------- Scoring
// response: MCQ "B", MSQ "A;C", NAT "12.5"; empty string = not attempted.
export function isCorrect(q, response) {
  if (response === "" || response == null) return false;
  if (q.type === "MCQ") return response === q.answer;
  if (q.type === "MSQ") return normMSQ(response) === normMSQ(q.answer);
  const v = parseFloat(response);
  if (!Number.isFinite(v)) return false;
  const a = String(q.answer);
  if (a.includes(" to ")) {
    const [lo, hi] = a.split(" to ").map(Number);
    return v >= lo - 1e-9 && v <= hi + 1e-9;
  }
  return Math.abs(v - Number(a)) <= 1e-9 + 1e-9 * Math.abs(Number(a));
}
export const normMSQ = (s) => String(s).split(/[;,\s]+/).filter(Boolean).map((x) => x.toUpperCase()).sort().join(";");

// GATE marking: MCQ wrong = -1/3 (1 mark) or -2/3 (2 marks); MSQ and NAT never negative.
export function marksFor(q, response) {
  if (response === "" || response == null) return 0;
  if (isCorrect(q, response)) return q.marks;
  return q.type === "MCQ" ? -q.marks / 3 : 0;
}
export function answerText(q) {
  if (q.type === "NAT") return String(q.answer).replace(" to ", " to ");
  return q.answer.split(";").join(", ");
}
