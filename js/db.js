// Storage layer. Two back ends with the same functions:
//   Supabase (real use)  and  Demo (this browser's localStorage, for trying things out).
import { CONFIG } from "./config.js";

const PENDING_KEY = "gda_pending_uploads";
const isSupabase = !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY);

// ---------------------------------------------------------------- Demo back end
const DEMO_KEY = "gda_demo_db";
function demoLoad() {
  try {
    const d = JSON.parse(localStorage.getItem(DEMO_KEY));
    if (d) return d;
  } catch (e) { /* fall through */ }
  return { attempts: [], responses: [], custom: [], status: [], flags: [], assigned: [] };
}
function demoSave(d) { localStorage.setItem(DEMO_KEY, JSON.stringify(d)); }

const demo = {
  async signIn(login, pin) {
    const u = CONFIG.USERS.find((x) => x.login === login);
    const d = CONFIG.DEMO[login];
    if (!u || !d || d.pin !== pin) throw new Error("Wrong name or PIN.");
    const user = { id: login, login, name: u.name, role: d.role };
    sessionStorage.setItem("gda_user", JSON.stringify(user));
    return user;
  },
  async restore() {
    try { return JSON.parse(sessionStorage.getItem("gda_user")); } catch (e) { return null; }
  },
  async signOut() { sessionStorage.removeItem("gda_user"); },
  async profiles() {
    return CONFIG.USERS.map((u) => ({ id: u.login, name: u.name, role: CONFIG.DEMO[u.login]?.role || "student" }));
  },
  async attempts(userId) {
    const d = demoLoad();
    return d.attempts.filter((a) => !userId || a.user_id === userId)
      .sort((a, b) => a.finished_at.localeCompare(b.finished_at));
  },
  async responses(userId) {
    const d = demoLoad();
    return d.responses.filter((r) => !userId || r.user_id === userId);
  },
  async insertAttempt(att, resp) {
    const d = demoLoad();
    if (!d.attempts.some((a) => a.id === att.id)) {
      d.attempts.push(att);
      d.responses.push(...resp);
      demoSave(d);
    }
  },
  async deleteAttempt(id) {
    const d = demoLoad();
    d.attempts = d.attempts.filter((a) => a.id !== id);
    d.responses = d.responses.filter((r) => r.attempt_id !== id);
    demoSave(d);
  },
  async custom() { return demoLoad().custom; },
  async upsertCustom(q) {
    const d = demoLoad();
    d.custom = d.custom.filter((x) => x.id !== q.id).concat([q]);
    demoSave(d);
  },
  async status() { return demoLoad().status; },
  async setStatus(question_id, disabled, note) {
    const d = demoLoad();
    d.status = d.status.filter((x) => x.question_id !== question_id)
      .concat([{ question_id, disabled, note, updated_at: new Date().toISOString() }]);
    demoSave(d);
  },
  async flags() { return demoLoad().flags; },
  async addFlag(question_id, note, user_id) {
    const d = demoLoad();
    d.flags.push({ id: Date.now(), question_id, note, user_id, resolved: false, created_at: new Date().toISOString() });
    demoSave(d);
  },
  async resolveFlag(id) {
    const d = demoLoad();
    d.flags.forEach((f) => { if (f.id === id) f.resolved = true; });
    demoSave(d);
  },
  async assigned() { return demoLoad().assigned; },
  async upsertAssigned(t) {
    const d = demoLoad();
    d.assigned = d.assigned.filter((x) => x.id !== t.id).concat([t]);
    demoSave(d);
  },
};

// ------------------------------------------------------------ Supabase back end
let sb = null;
function client() {
  if (!sb) sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
  return sb;
}
function check({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}
async function selectAll(build) {
  // Supabase returns at most 1000 rows per request: page through.
  const out = [];
  for (let from = 0; ; from += 1000) {
    const rows = check(await build().range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}
async function profileFor(uid) {
  const rows = check(await client().from("profiles").select("*").eq("user_id", uid));
  if (!rows.length) throw new Error("This login has no profile yet. Ask the teacher to run the profiles step in the README.");
  return rows[0];
}

const supa = {
  async signIn(login, pin) {
    const email = `${login}@${CONFIG.EMAIL_DOMAIN}`;
    const { data, error } = await client().auth.signInWithPassword({ email, password: pin });
    if (error) throw new Error(error.message === "Invalid login credentials" ? "Wrong name or PIN." : error.message);
    const p = await profileFor(data.user.id);
    return { id: data.user.id, login, name: p.display_name, role: p.role };
  },
  async restore() {
    const { data } = await client().auth.getSession();
    const s = data.session;
    if (!s) return null;
    try {
      const p = await profileFor(s.user.id);
      return { id: s.user.id, login: s.user.email.split("@")[0], name: p.display_name, role: p.role };
    } catch (e) { return null; }
  },
  async signOut() { await client().auth.signOut(); },
  async profiles() {
    const rows = check(await client().from("profiles").select("*"));
    return rows.map((p) => ({ id: p.user_id, name: p.display_name, role: p.role }));
  },
  async attempts(userId) {
    return selectAll(() => {
      let q = client().from("attempts").select("*").order("finished_at");
      return userId ? q.eq("user_id", userId) : q;
    });
  },
  async responses(userId) {
    return selectAll(() => {
      let q = client().from("responses").select("*").order("id");
      return userId ? q.eq("user_id", userId) : q;
    });
  },
  async insertAttempt(att, resp) {
    check(await client().from("attempts").upsert(att, { onConflict: "id" }));
    const rows = resp.map(({ user_id, ...r }) => ({ ...r, user_id }));
    for (let i = 0; i < rows.length; i += 500) {
      check(await client().from("responses").upsert(rows.slice(i, i + 500), { onConflict: "attempt_id,question_id" }));
    }
  },
  async deleteAttempt(id) { check(await client().from("attempts").delete().eq("id", id)); },
  async custom() { return selectAll(() => client().from("custom_questions").select("*").order("id")); },
  async upsertCustom(q) {
    const { created_by, created_at, ...row } = q;
    check(await client().from("custom_questions").upsert(row, { onConflict: "id" }));
  },
  async status() { return selectAll(() => client().from("question_status").select("*").order("question_id")); },
  async setStatus(question_id, disabled, note) {
    check(await client().from("question_status").upsert({ question_id, disabled, note, updated_at: new Date().toISOString() }));
  },
  async flags() { return check(await client().from("flags").select("*").order("created_at", { ascending: false })); },
  async addFlag(question_id, note) { check(await client().from("flags").insert({ question_id, note })); },
  async resolveFlag(id) { check(await client().from("flags").update({ resolved: true }).eq("id", id)); },
  async assigned() { return check(await client().from("assigned_tests").select("*").order("created_at")); },
  async upsertAssigned(t) {
    const { created_at, ...row } = t;
    check(await client().from("assigned_tests").upsert(row, { onConflict: "id" }));
  },
};

const B = isSupabase ? supa : demo;

// ------------------------------------------------------------ Public interface
export const db = {
  mode: isSupabase ? "supabase" : "demo",
  ...B,

  // Saving never loses work: if the upload fails it is queued and retried later.
  async saveAttempt(att, resp) {
    try {
      await B.insertAttempt(att, resp);
      return { saved: true };
    } catch (e) {
      const q = JSON.parse(localStorage.getItem(PENDING_KEY) || "[]");
      q.push({ att, resp });
      localStorage.setItem(PENDING_KEY, JSON.stringify(q));
      return { saved: false, error: e.message };
    }
  },
  pendingCount() { return JSON.parse(localStorage.getItem(PENDING_KEY) || "[]").length; },
  async flushPending(userId) {
    const q = JSON.parse(localStorage.getItem(PENDING_KEY) || "[]");
    const keep = [];
    for (const item of q) {
      if (item.att.user_id !== userId) { keep.push(item); continue; }
      try { await B.insertAttempt(item.att, item.resp); } catch (e) { keep.push(item); }
    }
    localStorage.setItem(PENDING_KEY, JSON.stringify(keep));
    return q.length - keep.length;
  },
};
