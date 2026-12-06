// Start-up, sign-in and page routing.
import { CONFIG } from "./config.js";
import { db } from "./db.js";
import { bank } from "./bank.js";
import { state, go, loading, resultView } from "./shared.js";
import { homeView, newView, practiceView, historyView, pyqView, examView } from "./student.js";
import { teacherHome, teacherStudent, questionsView, assignView } from "./teacher.js";
import { $, $$, esc, toast } from "./ui.js";

const routes = [
  [/^#\/home$/, () => homeView(), "student"],
  [/^#\/new(?:\/(mock|topic|mistakes))?$/, (m) => newView(m[1] || "mock"), "student"],
  [/^#\/practice$/, (m, p) => practiceView(p), "student"],
  [/^#\/history$/, () => historyView(), "student"],
  [/^#\/exam$/, () => examView(), "student"],
  [/^#\/pyq$/, () => pyqView()],
  [/^#\/result\/([\w-]+)$/, (m) => resultView(m[1])],
  [/^#\/teacher$/, () => teacherHome(), "teacher"],
  [/^#\/teacher\/student\/([\w-]+)$/, (m) => teacherStudent(m[1]), "teacher"],
  [/^#\/teacher\/questions$/, (m, p) => questionsView(p), "teacher"],
  [/^#\/teacher\/assign$/, () => assignView(), "teacher"],
];

async function route() {
  const [path, query] = (location.hash || "#/").split("?");
  if (!state.user) {
    if (path !== "#/login") { go("#/login"); return; }
    return loginView();
  }
  const home = state.user.role === "teacher" ? "#/teacher" : "#/home";
  if (path === "#/login" || path === "#/" || path === "") { go(home); return; }
  for (const [re, fn, role] of routes) {
    const m = path.match(re);
    if (!m) continue;
    if (role && role !== state.user.role) { go(home); return; }
    try { await fn(m, new URLSearchParams(query || "")); }
    catch (e) {
      console.error(e);
      $("#app").innerHTML = `<main class="page"><div class="card warn"><b>Something went wrong:</b> ${esc(e.message)}<p><a href="${home}">Back to start</a></p></div></main>`;
    }
    return;
  }
  go(home);
}

function loginView() {
  document.body.classList.remove("exam-mode");
  $("#app").innerHTML = `
  <div class="login">
    <div class="login-card">
      <div class="brand big"><span class="logo">DA</span> GATE DA Portal</div>
      <p class="muted">Practice tests, full GATE mocks and progress tracking.</p>
      <form id="lf">
        <fieldset class="who"><legend>Who are you?</legend>
          ${CONFIG.USERS.map((u, i) => `<label><input type="radio" name="who" value="${u.login}" ${i === 0 ? "checked" : ""}><span>${esc(u.name)}</span></label>`).join("")}
        </fieldset>
        <label class="fld">PIN <input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required minlength="6" maxlength="12"></label>
        <button class="btn btn-primary wide">Sign in</button>
        <p class="err" id="lerr" role="alert"></p>
      </form>
      ${db.mode === "demo" ? `<p class="demo-note"><b>Demo mode</b>: nothing is saved online yet. PINs: ${CONFIG.USERS.map((u) => `${esc(u.name)} ${CONFIG.DEMO[u.login]?.pin}`).join(" · ")}</p>` : ""}
    </div>
  </div>`;
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector("button");
    btn.disabled = true;
    $("#lerr").textContent = "";
    try {
      state.user = await db.signIn(f.who.value, f.pin.value);
      await afterLogin();
    } catch (err) {
      $("#lerr").textContent = err.message;
      btn.disabled = false;
    }
  };
}

async function afterLogin() {
  $("#app").innerHTML = loading("Loading the question bank…");
  await bank.load();
  state.profiles = await db.profiles();
  const n = await db.flushPending(state.user.id);
  if (n) toast(`Uploaded ${n} test(s) saved earlier on this device.`, "ok");
  route();
}

async function boot() {
  window.addEventListener("hashchange", route);
  try {
    state.user = await db.restore();
  } catch (e) { state.user = null; }
  if (state.user) await afterLogin();
  else route();
}
boot();
